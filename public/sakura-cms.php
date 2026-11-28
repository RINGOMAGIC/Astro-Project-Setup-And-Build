<?php
/**
 * ASKD AI Report — サーバー常駐型・軽量PHP管理画面 & 静的HTML即時生成エンジン (sakura-cms.php)
 *
 * 特徴:
 * - データベース不要・Node.js常駐不要（さくらレンタルサーバー スタンダードプラン単体で完結）
 * - PHP 7.4 / 8.x 両対応（PHP 8専用関数不使用）
 * - bcrypt (password_hash / password_verify) 認証 + パスワード変更機能 + セッション自動フォールバック
 * - さくらWAF対策: 更新・削除・状態変更はすべて POST (?api=...) + JSON Body + CSRFトークン検証
 * - 保存・公開状態変更と同時に 個別記事HTML / トップページ / カテゴリ一覧 / サイトマップ / .htaccess(410 Gone) を即時再生成
 * - PII（個人名・特定企業名）混入防止ガードレール内蔵
 * - backups/ への自動世代バックアップ（最新20世代保持）
 */

ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

define(
    'CMS_JSON_FLAGS',
    JSON_UNESCAPED_UNICODE
    | JSON_UNESCAPED_SLASHES
    | (defined('JSON_INVALID_UTF8_SUBSTITUTE') ? JSON_INVALID_UTF8_SUBSTITUTE : 0)
);

$GLOBALS['CMS_API_RESPONDED'] = false;

if (isset($_GET['api'])) {
    ob_start();
    register_shutdown_function(function () {
        $err = error_get_last();
        if (!empty($GLOBALS['CMS_API_RESPONDED'])) {
            return;
        }
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        if (!headers_sent()) {
            header('Content-Type: application/json; charset=UTF-8');
            header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
        }
        $msg = '予期しないサーバーエラーが発生しました。';
        if ($err && isset($err['message'])) {
            $msg = 'PHP Error: ' . $err['message'] . ' (line ' . $err['line'] . ')';
        }
        echo json_encode(array('ok' => false, 'error' => $msg), CMS_JSON_FLAGS);
    });
}

// ============================================================================
// 1. PHP 7.4 / 8.x 互換ヘルパー関数
// ============================================================================
function cms_starts_with($haystack, $needle)
{
    $haystack = (string)$haystack;
    $needle = (string)$needle;
    if ($needle === '') {
        return true;
    }
    return strpos($haystack, $needle) === 0;
}

function cms_ends_with($haystack, $needle)
{
    $haystack = (string)$haystack;
    $needle = (string)$needle;
    if ($needle === '') {
        return true;
    }
    $len = strlen($needle);
    if (strlen($haystack) < $len) {
        return false;
    }
    return substr($haystack, -$len) === $needle;
}

function cms_contains($haystack, $needle)
{
    $haystack = (string)$haystack;
    $needle = (string)$needle;
    if ($needle === '') {
        return true;
    }
    return strpos($haystack, $needle) !== false;
}

function cms_send_json($payload, $statusCode = 200)
{
    $GLOBALS['CMS_API_RESPONDED'] = true;
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    if (!headers_sent()) {
        http_response_code($statusCode);
        header('Content-Type: application/json; charset=UTF-8');
        header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
        header('Pragma: no-cache');
    }
    $json = json_encode($payload, CMS_JSON_FLAGS);
    if ($json === false) {
        $json = json_encode(
            array('ok' => false, 'error' => 'JSONエンコードに失敗しました: ' . json_last_error_msg()),
            CMS_JSON_FLAGS
        );
    }
    echo $json;
    exit;
}

// ============================================================================
// 2. パス設定・保護ディレクトリ初期化・セッション開始
// ============================================================================
define('CMS_ROOT_DIR', __DIR__);
define('CMS_SITE_URL', 'https://askd-ai.com');
define('CMS_BACKUPS_DIR', CMS_ROOT_DIR . '/backups');
define('CMS_SESSIONS_DIR', CMS_BACKUPS_DIR . '/.sessions');
define('CMS_AUTH_FILE', CMS_BACKUPS_DIR . '/.cms-auth.php');
define('CMS_MAX_BACKUPS', 20);

function cms_resolve_content_dir()
{
    // サーバー公開ディレクトリ配下の content/blog を優先し、ローカル開発時は ../src/content/blog も参照
    $serverDir = CMS_ROOT_DIR . '/content/blog';
    $localSrcDir = dirname(CMS_ROOT_DIR) . '/src/content/blog';
    if (is_dir($serverDir)) {
        return $serverDir;
    }
    if (is_dir($localSrcDir)) {
        return $localSrcDir;
    }
    @mkdir($serverDir, 0755, true);
    return $serverDir;
}

define('CMS_CONTENT_DIR', cms_resolve_content_dir());

function cms_init_protected_dirs()
{
    if (!is_dir(CMS_BACKUPS_DIR)) {
        @mkdir(CMS_BACKUPS_DIR, 0700, true);
    }
    if (!is_dir(CMS_SESSIONS_DIR)) {
        @mkdir(CMS_SESSIONS_DIR, 0700, true);
    }
    if (!is_dir(CMS_CONTENT_DIR)) {
        @mkdir(CMS_CONTENT_DIR, 0755, true);
    }

    $denyHtaccess = "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order deny,allow\n  Deny from all\n</IfModule>\n";
    if (!file_exists(CMS_BACKUPS_DIR . '/.htaccess')) {
        @file_put_contents(CMS_BACKUPS_DIR . '/.htaccess', $denyHtaccess);
    }
    $contentParent = dirname(CMS_CONTENT_DIR);
    if (basename($contentParent) === 'content' && !file_exists($contentParent . '/.htaccess')) {
        @file_put_contents($contentParent . '/.htaccess', $denyHtaccess);
    }
}

function cms_init_session()
{
    cms_init_protected_dirs();
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $savePath = session_save_path();
    if (empty($savePath) || !@is_dir($savePath) || !@is_writable($savePath)) {
        if (@is_dir(CMS_SESSIONS_DIR) && @is_writable(CMS_SESSIONS_DIR)) {
            @session_save_path(CMS_SESSIONS_DIR);
        }
    }

    @session_name('ASKD_CMS_SESS');
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);

    if (PHP_VERSION_ID >= 70300) {
        @session_set_cookie_params(array(
            'lifetime' => 86400 * 7,
            'path' => '/',
            'secure' => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ));
    } else {
        @session_set_cookie_params(86400 * 7, '/; samesite=Lax', '', $isHttps, true);
    }

    if (!@session_start()) {
        @session_save_path(CMS_SESSIONS_DIR);
        @session_start();
    }

    if (empty($_SESSION['csrf_token'])) {
        try {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        } catch (Exception $e) {
            $_SESSION['csrf_token'] = sha1(uniqid((string)mt_rand(), true));
        }
    }
}

// ============================================================================
// 3. 認証管理 (backups/.cms-auth.php + bcrypt)
// ============================================================================
function cms_load_auth_config()
{
    $defaultPassword = 'askd-admin-2026';
    $envHash = getenv('ASKD_CMS_PASSWORD_HASH');
    $envUser = getenv('ASKD_CMS_USER');

    if (file_exists(CMS_AUTH_FILE)) {
        $data = @include CMS_AUTH_FILE;
        if (is_array($data) && !empty($data['hash'])) {
            return array(
                'user' => isset($data['user']) ? (string)$data['user'] : 'askd-ai.com',
                'allowed_users' => array('askd-ai.com', 'admin', isset($data['user']) ? (string)$data['user'] : 'admin'),
                'hash' => (string)$data['hash'],
                'is_default' => !empty($data['is_default']),
                'updated_at' => isset($data['updated_at']) ? (string)$data['updated_at'] : '',
            );
        }
    }

    $hash = !empty($envHash) ? $envHash : password_hash($defaultPassword, PASSWORD_DEFAULT);
    $config = array(
        'user' => !empty($envUser) ? $envUser : 'askd-ai.com',
        'allowed_users' => array('askd-ai.com', 'admin'),
        'hash' => $hash,
        'is_default' => empty($envHash),
        'updated_at' => date('c'),
    );
    cms_save_auth_config($config);
    return $config;
}

function cms_save_auth_config($config)
{
    cms_init_protected_dirs();
    $export = var_export(array(
        'user' => isset($config['user']) ? (string)$config['user'] : 'askd-ai.com',
        'hash' => (string)$config['hash'],
        'is_default' => !empty($config['is_default']),
        'updated_at' => isset($config['updated_at']) ? (string)$config['updated_at'] : date('c'),
    ), true);
    $phpContent = "<?php\n// ASKD AI Report CMS Auth Config (Auto-generated)\nreturn " . $export . ";\n";
    @file_put_contents(CMS_AUTH_FILE, $phpContent, LOCK_EX);
    @chmod(CMS_AUTH_FILE, 0600);
}

function cms_is_authenticated()
{
    if (PHP_SAPI === 'cli' && !empty($_SERVER['CMS_CLI_BYPASS'])) {
        return true;
    }
    return !empty($_SESSION['cms_authenticated']);
}

function cms_verify_csrf($token)
{
    if (PHP_SAPI === 'cli' && !empty($_SERVER['CMS_CLI_BYPASS'])) {
        return true;
    }
    if (empty($_SESSION['csrf_token']) || empty($token)) {
        return false;
    }
    return hash_equals((string)$_SESSION['csrf_token'], (string)$token);
}

// ============================================================================
// 4. PII（個人特定情報・固有企業名）混入防止ガードレール
//    ※ソースコード自体にリテラル文字列を残さないよう Unicode エスケープから復元
// ============================================================================
function cms_get_prohibited_terms()
{
    $encodedJson = '["\u5929\u91ce","\u660c\u5f66","\u96c5\u5f66","\u004dasahiko","\u0041mano","\u0061mano","\u0044CR","\u7b2c\u4e00\u30b3\u30f3\u30d4\u30e5\u30fc\u30bf\u30ea\u30bd\u30fc\u30b9","\u65e5\u672c\u0049BM","\u30a2\u30a4\u30fb\u30d3\u30fc\u30fb\u30a8\u30e0","\u65e5\u7acb\u88fd\u4f5c\u6240","\u5927\u962a\u30ac\u30b9","\u795e\u6238\u5e02\u5f79\u6240","\u798f\u5ca1\u770c\u5e81","\u9577\u83f1\u30bd\u30d5\u30c8\u30a6\u30a7\u30a2","\u004eTT\u30c7\u30fc\u30bfMHI","\u9577\u5d0e\u81ea\u52d5\u8eca","\u9577\u5d0e\u30d0\u30b9","\u30b3\u30b3\u30a6\u30a9\u30fc\u30af","\u30a8\u30cc\u30bf\u30b9","\u592a\u6d0b\u6280\u7814","\u0072ingomagic\u002esakuraweb\u002ecom","\u006cinkedin\u002ecom"]';
    $list = json_decode($encodedJson, true);
    return is_array($list) ? $list : array();
}

function cms_scan_for_pii($text)
{
    $text = (string)$text;
    $found = array();
    foreach (cms_get_prohibited_terms() as $term) {
        if ($term !== '' && cms_contains($text, $term)) {
            $found[] = $term;
        }
    }
    return $found;
}

// ============================================================================
// 5. カテゴリ定義・Markdown フロントマター解析・シリアライズ
// ============================================================================
function cms_get_categories()
{
    return array(
        'dx-practice' => array(
            'slug' => 'dx-practice',
            'label' => '現場DX実践記',
            'desc' => '業務プロセス改善・SaaS導入・現場定着の実践知',
        ),
        'tech-infra' => array(
            'slug' => 'tech-infra',
            'label' => 'テクニカル・AI基盤',
            'desc' => '生成AI検証・クラウド基盤・自律型AI決済アーキテクチャ',
        ),
        'business-governance' => array(
            'slug' => 'business-governance',
            'label' => '経営・ガバナンス',
            'desc' => 'IT投資判断・セキュリティ・BCP・経営ガバナンス',
        ),
    );
}

function cms_parse_yaml_scalar($val)
{
    $val = trim((string)$val);
    if ($val === 'true') {
        return true;
    }
    if ($val === 'false') {
        return false;
    }
    if ((cms_starts_with($val, '"') && cms_ends_with($val, '"'))
        || (cms_starts_with($val, "'") && cms_ends_with($val, "'"))) {
        $decoded = json_decode($val, true);
        if ($decoded !== null) {
            return $decoded;
        }
        return substr($val, 1, -1);
    }
    if (cms_starts_with($val, '[') && cms_ends_with($val, ']')) {
        $arr = json_decode($val, true);
        if (is_array($arr)) {
            return $arr;
        }
    }
    return $val;
}

function cms_parse_markdown_file($filePath)
{
    $raw = @file_get_contents($filePath);
    if ($raw === false) {
        return null;
    }
    // UTF-8 正規化
    if (function_exists('mb_check_encoding') && !mb_check_encoding($raw, 'UTF-8')) {
        $raw = mb_convert_encoding($raw, 'UTF-8', 'UTF-8,SJIS-win,EUC-JP');
    }

    $fm = array();
    $body = $raw;
    if (preg_match('/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/', $raw, $m)) {
        $fmRaw = $m[1];
        $body = $m[2];
        $lines = preg_split('/\r?\n/', $fmRaw);
        foreach ($lines as $line) {
            if (preg_match('/^([A-Za-z0-9_]+):\s*(.*)$/', $line, $lm)) {
                $key = $lm[1];
                $fm[$key] = cms_parse_yaml_scalar($lm[2]);
            }
        }
    }

    $filename = basename($filePath);
    $fallbackId = preg_replace('/^post-|\.md$/', '', $filename);
    $postId = isset($fm['postId']) && (string)$fm['postId'] !== ''
        ? (string)$fm['postId']
        : (isset($fm['slug']) && (string)$fm['slug'] !== '' ? (string)$fm['slug'] : $fallbackId);

    $categories = cms_get_categories();
    $cat = isset($fm['category']) && isset($categories[$fm['category']])
        ? (string)$fm['category']
        : 'dx-practice';

    $draft = !empty($fm['draft']);
    $tags = array();
    if (isset($fm['tags'])) {
        if (is_array($fm['tags'])) {
            $tags = $fm['tags'];
        } elseif (is_string($fm['tags']) && trim($fm['tags']) !== '') {
            $tags = array_values(array_filter(array_map('trim', explode(',', $fm['tags']))));
        }
    }

    $plainText = preg_replace('/<style[\s\S]*?<\/style>/i', '', $body);
    $plainText = preg_replace('/<script[\s\S]*?<\/script>/i', '', $plainText);
    $plainText = strip_tags($plainText);
    $plainText = preg_replace('/\s+/u', '', $plainText);
    $charCount = function_exists('mb_strlen') ? mb_strlen($plainText, 'UTF-8') : strlen($plainText);

    return array(
        'file' => $filename,
        'postId' => $postId,
        'slug' => $postId,
        'numId' => is_numeric($postId) ? (int)$postId : 0,
        'title' => isset($fm['title']) ? (string)$fm['title'] : '',
        'description' => isset($fm['description']) ? (string)$fm['description'] : '',
        'pubDate' => isset($fm['pubDate']) ? (string)$fm['pubDate'] : date('Y-m-d'),
        'updatedDate' => isset($fm['updatedDate']) ? (string)$fm['updatedDate'] : '',
        'category' => $cat,
        'categoryLabel' => $categories[$cat]['label'],
        'heroImage' => isset($fm['heroImage']) ? (string)$fm['heroImage'] : '',
        'tags' => $tags,
        'draft' => $draft,
        'status' => $draft ? 'draft' : 'published',
        'charCount' => $charCount,
        'url' => '/archives/' . $postId,
        'body' => trim(str_replace("\r\n", "\n", $body)),
    );
}

function cms_serialize_markdown($post)
{
    $categories = cms_get_categories();
    $postId = trim((string)(isset($post['postId']) ? $post['postId'] : (isset($post['slug']) ? $post['slug'] : '')));
    $title = trim(preg_replace('/\r?\n/', ' ', (string)(isset($post['title']) ? $post['title'] : '')));
    $description = trim(preg_replace('/\r?\n/', ' ', (string)(isset($post['description']) ? $post['description'] : '')));
    $pubDate = trim((string)(isset($post['pubDate']) && $post['pubDate'] !== '' ? $post['pubDate'] : date('Y-m-d')));
    $updatedDate = trim((string)(isset($post['updatedDate']) ? $post['updatedDate'] : ''));
    $category = isset($post['category']) && isset($categories[$post['category']]) ? $post['category'] : 'dx-practice';
    $heroImage = trim((string)(isset($post['heroImage']) ? $post['heroImage'] : ''));
    $draft = !empty($post['draft']) || (isset($post['status']) && $post['status'] === 'draft');

    $tags = array();
    if (!empty($post['tags'])) {
        if (is_array($post['tags'])) {
            $tags = array_values(array_filter(array_map('trim', $post['tags'])));
        } elseif (is_string($post['tags'])) {
            $tags = array_values(array_filter(array_map('trim', explode(',', $post['tags']))));
        }
    }

    $body = trim(str_replace("\r\n", "\n", (string)(isset($post['body']) ? $post['body'] : '')));

    if ($description === '' && $body !== '') {
        $plain = trim(preg_replace('/\s+/u', ' ', strip_tags($body)));
        $description = function_exists('mb_substr')
            ? mb_substr($plain, 0, 130, 'UTF-8') . (mb_strlen($plain, 'UTF-8') > 130 ? '…' : '')
            : substr($plain, 0, 260);
    }

    $lines = array(
        '---',
        'postId: ' . json_encode($postId, CMS_JSON_FLAGS),
        'title: ' . json_encode($title, CMS_JSON_FLAGS),
        'description: ' . json_encode($description, CMS_JSON_FLAGS),
        'pubDate: ' . $pubDate,
    );
    if ($updatedDate !== '' && $updatedDate !== $pubDate) {
        $lines[] = 'updatedDate: ' . $updatedDate;
    }
    $lines[] = 'category: ' . json_encode($category, CMS_JSON_FLAGS);
    if ($heroImage !== '') {
        $lines[] = 'heroImage: ' . json_encode($heroImage, CMS_JSON_FLAGS);
    }
    if (!empty($tags)) {
        $lines[] = 'tags: ' . json_encode($tags, CMS_JSON_FLAGS);
    }
    $lines[] = 'draft: ' . ($draft ? 'true' : 'false');
    $lines[] = '---';

    return implode("\n", $lines) . "\n\n" . $body . "\n";
}

function cms_list_all_posts()
{
    $files = @glob(CMS_CONTENT_DIR . '/*.md');
    if (!is_array($files)) {
        $files = array();
    }
    $posts = array();
    $maxId = 900;

    foreach ($files as $filePath) {
        $parsed = cms_parse_markdown_file($filePath);
        if ($parsed === null) {
            continue;
        }
        if ($parsed['numId'] > $maxId) {
            $maxId = $parsed['numId'];
        }
        $posts[] = $parsed;
    }

    // 公開日降順 -> 数値ID降順
    usort($posts, function ($a, $b) {
        $cmp = strcmp($b['pubDate'], $a['pubDate']);
        if ($cmp !== 0) {
            return $cmp;
        }
        return $b['numId'] - $a['numId'];
    });

    $nextPostId = (string)($maxId < 900 ? 901 : $maxId + 1);
    return array(
        'posts' => $posts,
        'nextPostId' => $nextPostId,
    );
}

// ============================================================================
// 6. バックアップ世代管理 (最新20世代)
// ============================================================================
function cms_create_backup($postId, $prefix = 'backup')
{
    cms_init_protected_dirs();
    $safeId = preg_replace('/[^0-9A-Za-z_-]/', '', (string)$postId);
    $srcPath = CMS_CONTENT_DIR . '/post-' . $safeId . '.md';
    if (!file_exists($srcPath)) {
        return null;
    }

    $stamp = date('Ymd-His');
    $backupName = $prefix . '_post-' . $safeId . '_' . $stamp . '.md';
    $destPath = CMS_BACKUPS_DIR . '/' . $backupName;
    @copy($srcPath, $destPath);

    // 世代ローテーション（最新 CMS_MAX_BACKUPS 件を残す）
    $backupFiles = @glob(CMS_BACKUPS_DIR . '/*.md');
    if (is_array($backupFiles) && count($backupFiles) > CMS_MAX_BACKUPS) {
        usort($backupFiles, function ($a, $b) {
            return @filemtime($b) - @filemtime($a);
        });
        $toDelete = array_slice($backupFiles, CMS_MAX_BACKUPS);
        foreach ($toDelete as $oldFile) {
            @unlink($oldFile);
        }
    }

    return $backupName;
}

// ============================================================================
// 7. Markdown -> HTML 変換 & 目次生成エンジン (純粋Markdown・HTML混在両対応)
// ============================================================================
function cms_escape_html($str)
{
    return htmlspecialchars((string)$str, ENT_QUOTES, 'UTF-8');
}

function cms_slugify_heading($text, $index)
{
    $plain = trim(strip_tags((string)$text));
    $slug = preg_replace('/[^\p{L}\p{N}_-]+/u', '-', $plain);
    $slug = trim($slug, '-');
    if ($slug === '') {
        $slug = 'section-' . $index;
    }
    return function_exists('mb_strtolower') ? mb_strtolower($slug, 'UTF-8') : strtolower($slug);
}

function cms_render_inline_markdown($text)
{
    // インラインコード `code`
    $codePlaceholders = array();
    $text = preg_replace_callback('/`([^`\n]+)`/', function ($m) use (&$codePlaceholders) {
        $key = '%%INLINECODE_' . count($codePlaceholders) . '%%';
        $codePlaceholders[$key] = '<code>' . cms_escape_html($m[1]) . '</code>';
        return $key;
    }, $text);

    // 画像 ![alt](url)
    $text = preg_replace_callback('/!\[([^\]]*)\]\(([^)]+)\)/', function ($m) {
        return '<img src="' . cms_escape_html(trim($m[2])) . '" alt="' . cms_escape_html($m[1]) . '" loading="lazy">';
    }, $text);

    // リンク [label](url)
    $text = preg_replace_callback('/\[([^\]]+)\]\(([^)]+)\)/', function ($m) {
        $url = trim($m[2]);
        $target = (cms_starts_with($url, 'http://') || cms_starts_with($url, 'https://'))
            ? ' target="_blank" rel="noopener"'
            : '';
        return '<a href="' . cms_escape_html($url) . '"' . $target . '>' . $m[1] . '</a>';
    }, $text);

    // 太字 **bold**
    $text = preg_replace('/\*\*([^*]+)\*\*/u', '<strong>$1</strong>', $text);

    foreach ($codePlaceholders as $key => $val) {
        $text = str_replace($key, $val, $text);
    }
    return $text;
}

function cms_markdown_to_html($markdown)
{
    $text = str_replace("\r\n", "\n", trim((string)$markdown));
    // [SIMULATION_CTA:...] プレースホルダーを生文字列として残さず除去
    $text = preg_replace('/\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]/', '', $text);
    $text = trim($text);
    if ($text === '') {
        return array('html' => '', 'toc' => array());
    }

    // 1. フェンスドコードブロック ```lang ... ``` を退避
    $codeBlocks = array();
    $text = preg_replace_callback('/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/', function ($m) use (&$codeBlocks) {
        $key = '%%CODEBLOCK_' . count($codeBlocks) . '%%';
        $langAttr = $m[1] !== '' ? ' class="language-' . cms_escape_html($m[1]) . '"' : '';
        $codeBlocks[$key] = '<pre><code' . $langAttr . '>' . cms_escape_html(rtrim($m[2], "\n")) . '</code></pre>';
        return "\n\n" . $key . "\n\n";
    }, $text);

    $lines = explode("\n", $text);
    $out = array();
    $inUl = false;
    $inOl = false;
    $inTable = false;
    $tableHeaderDone = false;
    $paragraphBuffer = array();

    $flushParagraph = function () use (&$paragraphBuffer, &$out) {
        if (empty($paragraphBuffer)) {
            return;
        }
        $joined = trim(implode("\n", $paragraphBuffer));
        $paragraphBuffer = array();
        if ($joined === '') {
            return;
        }
        // 既にブロックHTML要素で始まる場合はそのまま出力
        if (preg_match('/^<(h[1-6]|div|ul|ol|li|table|thead|tbody|tr|th|td|pre|blockquote|p|hr|section|article|aside|figure)\b/i', $joined)) {
            $out[] = cms_render_inline_markdown($joined);
        } else {
            $out[] = '<p>' . cms_render_inline_markdown($joined) . '</p>';
        }
    };

    $closeLists = function () use (&$inUl, &$inOl, &$inTable, &$tableHeaderDone, &$out) {
        if ($inUl) {
            $out[] = '</ul>';
            $inUl = false;
        }
        if ($inOl) {
            $out[] = '</ol>';
            $inOl = false;
        }
        if ($inTable) {
            $out[] = '</tbody></table>';
            $inTable = false;
            $tableHeaderDone = false;
        }
    };

    $count = count($lines);
    for ($i = 0; $i < $count; $i++) {
        $line = $lines[$i];
        $trimmed = trim($line);

        // 空行
        if ($trimmed === '' || $trimmed === '&nbsp;') {
            $flushParagraph();
            $closeLists();
            continue;
        }

        // 退避したコードブロック
        if (isset($codeBlocks[$trimmed])) {
            $flushParagraph();
            $closeLists();
            $out[] = $codeBlocks[$trimmed];
            continue;
        }

        // Markdown見出し (# ~ ####)
        if (preg_match('/^(#{1,4})\s+(.+)$/', $trimmed, $hm)) {
            $flushParagraph();
            $closeLists();
            $level = strlen($hm[1]);
            if ($level === 1) {
                $level = 2; // 記事本文内の # は h2 に正規化
            }
            $out[] = '<h' . $level . '>' . cms_render_inline_markdown(trim($hm[2])) . '</h' . $level . '>';
            continue;
        }

        // 水平線
        if (preg_match('/^(---|\*\*\*|___)$/', $trimmed)) {
            $flushParagraph();
            $closeLists();
            $out[] = '<hr>';
            continue;
        }

        // 引用 (>)
        if (preg_match('/^>\s?(.*)$/', $trimmed, $qm)) {
            $flushParagraph();
            $closeLists();
            $out[] = '<blockquote><p>' . cms_render_inline_markdown($qm[1]) . '</p></blockquote>';
            continue;
        }

        // Markdownテーブル (| col1 | col2 |)
        if (cms_starts_with($trimmed, '|') && cms_ends_with($trimmed, '|')) {
            $flushParagraph();
            if ($inUl || $inOl) {
                $closeLists();
            }
            // 区切り行 (|---|---|) はスキップ
            if (preg_match('/^\|[\s:-]+\|/', $trimmed) && !preg_match('/[^\s|:-]/', $trimmed)) {
                continue;
            }
            $cells = array_map('trim', explode('|', trim($trimmed, '|')));
            if (!$inTable) {
                $inTable = true;
                $tableHeaderDone = false;
                $out[] = '<table><thead><tr>';
                foreach ($cells as $cell) {
                    $out[] = '<th>' . cms_render_inline_markdown($cell) . '</th>';
                }
                $out[] = '</tr></thead><tbody>';
                $tableHeaderDone = true;
            } else {
                $out[] = '<tr>';
                foreach ($cells as $cell) {
                    $out[] = '<td>' . cms_render_inline_markdown($cell) . '</td>';
                }
                $out[] = '</tr>';
            }
            continue;
        }

        // 箇条書きリスト (- item / * item)
        if (preg_match('/^[-*]\s+(.+)$/', $trimmed, $ulm)) {
            $flushParagraph();
            if ($inOl || $inTable) {
                $closeLists();
            }
            if (!$inUl) {
                $out[] = '<ul>';
                $inUl = true;
            }
            $out[] = '<li>' . cms_render_inline_markdown($ulm[1]) . '</li>';
            continue;
        }

        // 番号付きリスト (1. item)
        if (preg_match('/^\d+\.\s+(.+)$/', $trimmed, $olm)) {
            $flushParagraph();
            if ($inUl || $inTable) {
                $closeLists();
            }
            if (!$inOl) {
                $out[] = '<ol>';
                $inOl = true;
            }
            $out[] = '<li>' . cms_render_inline_markdown($olm[1]) . '</li>';
            continue;
        }

        // 既存のHTMLブロック行 (<h2>..., <ul>..., </table>, <aside>..., <p>..., <a>..., <img>... 等)
        if (preg_match('/^<\/?(h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|div|pre|blockquote|aside|p|span|section|article|figure|a|img)\b/i', $trimmed)) {
            $flushParagraph();
            $closeLists();
            $out[] = cms_render_inline_markdown($line);
            continue;
        }

        $paragraphBuffer[] = $line;
    }

    $flushParagraph();
    $closeLists();

    $html = implode("\n", $out);

    // 見出し (h2, h3) にアンカーIDを付与し、目次配列を抽出
    $toc = array();
    $headingIndex = 0;
    $html = preg_replace_callback('/<(h[23])([^>]*)>([\s\S]*?)<\/\1>/i', function ($m) use (&$toc, &$headingIndex) {
        $headingIndex++;
        $tag = strtolower($m[1]);
        $attrs = $m[2];
        $inner = $m[3];
        $plainTitle = trim(strip_tags($inner));
        if (preg_match('/\bid=["\']([^"\']+)["\']/', $attrs, $idm)) {
            $id = $idm[1];
        } else {
            $id = cms_slugify_heading($plainTitle, $headingIndex);
            $attrs .= ' id="' . cms_escape_html($id) . '"';
        }
        if ($plainTitle !== '') {
            $toc[] = array(
                'level' => $tag === 'h2' ? 2 : 3,
                'id' => $id,
                'text' => $plainTitle,
            );
        }
        return '<' . $tag . $attrs . '>' . $inner . '</' . $tag . '>';
    }, $html);

    return array(
        'html' => $html,
        'toc' => $toc,
    );
}

// ============================================================================
// 8. 公開HTML・サイトマップ・.htaccess 即時再生成エンジン
// ============================================================================
function cms_detect_css_href()
{
    $cssFiles = @glob(CMS_ROOT_DIR . '/_astro/*.css');
    if (is_array($cssFiles) && !empty($cssFiles)) {
        usort($cssFiles, function ($a, $b) {
            return @filemtime($b) - @filemtime($a);
        });
        return '/_astro/' . basename($cssFiles[0]);
    }
    if (file_exists(CMS_ROOT_DIR . '/index.html')) {
        $idx = (string)@file_get_contents(CMS_ROOT_DIR . '/index.html');
        if (preg_match('/href=["\'](\/_astro\/[^"\']+\.css)["\']/', $idx, $m)) {
            return $m[1];
        }
    }
    return '/_astro/_id_.DdN1AHaL.css';
}

function cms_format_jp_date($ymd)
{
    $ts = @strtotime((string)$ymd);
    if (!$ts) {
        return (string)$ymd;
    }
    return date('Y/n/j', $ts);
}

function cms_format_iso_date($ymd)
{
    $ts = @strtotime((string)$ymd);
    if (!$ts) {
        return date('Y-m-d') . 'T00:00:00.000Z';
    }
    return date('Y-m-d', $ts) . 'T00:00:00.000Z';
}

function cms_render_base_layout($params)
{
    $title = isset($params['title']) ? (string)$params['title'] : 'ASKD AI Report';
    $pageTitle = ($title === 'ASKD AI Report')
        ? 'ASKD AI Report｜自律決済と次世代ITインフラの未来'
        : $title . ' | ASKD AI Report';
    $description = isset($params['description']) && $params['description'] !== ''
        ? (string)$params['description']
        : '約40年のITインフラ・企業経営の実務経験をもとに、中小企業の現場DX、自律型AI決済、破綻しないシステム運用設計を記録する実践メディア。';
    $canonicalPath = isset($params['canonicalPath']) ? (string)$params['canonicalPath'] : '/';
    $canonicalUrl = rtrim(CMS_SITE_URL, '/') . ($canonicalPath === '/' ? '/' : rtrim($canonicalPath, '/'));
    $ogImageRel = isset($params['ogImage']) && $params['ogImage'] !== ''
        ? (string)$params['ogImage']
        : '/images/default-ogp.png';
    $ogImageUrl = cms_starts_with($ogImageRel, 'http')
        ? $ogImageRel
        : rtrim(CMS_SITE_URL, '/') . '/' . ltrim($ogImageRel, '/');
    $jsonLd = isset($params['jsonLd']) ? (string)$params['jsonLd'] : '';
    $mainHtml = isset($params['mainHtml']) ? (string)$params['mainHtml'] : '';
    $cssHref = cms_detect_css_href();
    $year = date('Y');

    $headExtra = '';
    if ($jsonLd !== '') {
        $headExtra = "\n" . '<script type="application/ld+json">' . $jsonLd . '</script>';
    }

    return '<!DOCTYPE html><html lang="ja"> <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="text-scale" content="scale"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" type="image/png" href="/favicon-48x48.png" sizes="48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180"><title>'
        . cms_escape_html($pageTitle)
        . '</title><meta name="description" content="'
        . cms_escape_html($description)
        . '"><meta name="author" content="ギークおじ（ASKD AI Report 編集部）"><link rel="canonical" href="'
        . cms_escape_html($canonicalUrl)
        . '"><meta property="og:type" content="article"><meta property="og:title" content="'
        . cms_escape_html($pageTitle)
        . '"><meta property="og:description" content="'
        . cms_escape_html($description)
        . '"><meta property="og:url" content="'
        . cms_escape_html($canonicalUrl)
        . '"><meta property="og:image" content="'
        . cms_escape_html($ogImageUrl)
        . '"><meta name="twitter:card" content="summary_large_image"><!-- Google tag (gtag.js) --><script async src="https://www.googletagmanager.com/gtag/js?id=G-T0KBX75SPV"></script><script>window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag(\'js\', new Date());gtag(\'config\', \'G-T0KBX75SPV\');</script><!-- Google AdSense --><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4391113562228146" crossorigin="anonymous"></script><link rel="stylesheet" href="'
        . cms_escape_html($cssHref)
        . '">'
        . $headExtra
        . '</head> <body> <header class="site-header"> <div class="container header-inner"> <a href="/" class="site-logo">ASKD AI Report</a> <nav class="site-nav"> <a href="/category/dx-practice">現場DX実践記</a> <a href="/category/tech-infra">テクニカル・AI基盤</a> <a href="/category/business-governance">経営・ガバナンス</a> <a href="/sim">試算・検証ラボ</a> <a href="/profile">運営者情報</a> </nav> </div> </header> <main class="container main-content"> '
        . $mainHtml
        . ' </main> <footer class="site-footer"> <div class="container footer-inner"> <div class="footer-brand"> <strong>ASKD AI Report</strong> <p>現場・経営・未来を結ぶ、持続可能なIT実装の記録</p> </div> <div class="footer-links"> <a href="/sim">試算・検証ラボ</a> <a href="/profile">運営者プロフィール</a> <a href="https://note.com/ringomagic/" target="_blank" rel="noopener">note</a> <a href="/privacy">プライバシーポリシー</a> <a href="/contact">お問い合わせ</a> </div> <p class="copyright">&copy; '
        . $year
        . ' ASKD AI Report. All rights reserved.</p> </div> </footer> </body></html>';
}

function cms_render_simulation_cta_card($category)
{
    $defaults = array(
        'tech-infra' => array(
            'categoryLabel' => 'テクニカル・AI基盤',
            'simulatorTitle' => 'クラウド容量課金 vs 国産サーバー・買い切り基盤 5年総コスト（TCO）比較シミュレーター',
            'simulatorDesc' => '利用人数、1人あたり月額SaaS単価、容量追加オプション費と、比較対象の国産サーバー/VPS月額や買い切りNAS・PC初期費用をスライダー操作し、5年間の累積支払額・損益分岐月数・コスト削減額をリアルタイム可視化します。',
            'simulatorUrl' => '/sim/cloud-tco',
        ),
        'business-governance' => array(
            'categoryLabel' => '経営・ガバナンス',
            'simulatorTitle' => '中小企業セキュリティ対策（SECURITY ACTION / SCS評価対応）・AI統制 優先度＆概算コスト診断',
            'simulatorDesc' => '特権IDのFIDO2物理キー認証、生成AIの入力学習オフ統制、退職者アカウント即日棚卸し、3-2-1バックアップとログ保全等のチェック項目から、現在の統制スコア・優先対策事項・最小構成での概算初期／月額コストを算出します。',
            'simulatorUrl' => '/sim/security-governance',
        ),
        'dx-practice' => array(
            'categoryLabel' => '現場DX実践記',
            'simulatorTitle' => 'バックオフィス手作業削減・AI導入 投資回収（ROI）シミュレーター',
            'simulatorDesc' => '月間の定型作業時間、担当者時間単価、自動化による削減率、導入初期費用・月額維持費をスライダー操作し、年間創出価値・投資回収期間・3年累計純メリット額を算出します。',
            'simulatorUrl' => '/sim/backoffice-roi',
        ),
    );

    $jsonFile = CMS_ROOT_DIR . '/data/monetize-links.json';
    if (file_exists($jsonFile)) {
        $parsed = @json_decode((string)@file_get_contents($jsonFile), true);
        if (is_array($parsed) && isset($parsed[$category])) {
            $defaults[$category] = array_merge($defaults[$category], $parsed[$category]);
        }
    }

    $item = isset($defaults[$category]) ? $defaults[$category] : $defaults['tech-infra'];

    return '<aside class="sim-cta-card" aria-label="関連する実務シミュレーター">'
        . '<div class="sim-cta-inner">'
        . '<div class="sim-cta-meta"><span class="sim-cta-badge">インタラクティブ実務試算｜' . cms_escape_html($item['categoryLabel']) . '</span></div>'
        . '<h2 class="sim-cta-title">' . cms_escape_html($item['simulatorTitle']) . '</h2>'
        . '<p class="sim-cta-desc">' . cms_escape_html($item['simulatorDesc']) . '</p>'
        . '<div class="sim-cta-actions">'
        . '<a href="' . cms_escape_html($item['simulatorUrl']) . '" class="btn-primary sim-cta-btn">このテーマの試算シミュレーターを開く &rarr;</a>'
        . '<a href="/sim" class="sim-cta-sublink">全シミュレーター・実務ひな形一覧（試算・検証ラボ）を見る</a>'
        . '</div></div></aside>';
}

function cms_render_article_page($post, $prevPost = null, $nextPost = null)
{
    $rendered = cms_markdown_to_html($post['body']);
    $bodyHtml = $rendered['html'];
    $toc = $rendered['toc'];

    // 目次 (見出しが2つ以上ある場合)
    $tocHtml = '';
    if (count($toc) >= 2) {
        $tocItems = array();
        foreach ($toc as $item) {
            $indentStyle = $item['level'] === 3 ? ' style="margin-left:1.25rem;font-size:0.92em;"' : '';
            $tocItems[] = '<li' . $indentStyle . '><a href="#' . cms_escape_html($item['id']) . '">'
                . cms_escape_html($item['text']) . '</a></li>';
        }
        $tocHtml = '<nav class="info-box toc-box" aria-label="目次"><div class="info-box-title">目次</div><ol style="margin:0;padding-left:1.25rem;">'
            . implode('', $tocItems)
            . '</ol></nav>';
    }

    // 前後記事ナビゲーション
    $navHtml = '';
    if ($prevPost !== null || $nextPost !== null) {
        $navParts = array();
        if ($prevPost !== null) {
            $navParts[] = '<a href="/archives/' . cms_escape_html($prevPost['postId']) . '" class="tool-card" style="text-decoration:none;">'
                . '<span class="tool-card-badge">&larr; 前の記事</span>'
                . '<strong style="color:var(--color-accent);font-size:0.95rem;">' . cms_escape_html($prevPost['title']) . '</strong>'
                . '</a>';
        }
        if ($nextPost !== null) {
            $navParts[] = '<a href="/archives/' . cms_escape_html($nextPost['postId']) . '" class="tool-card" style="text-decoration:none;">'
                . '<span class="tool-card-badge">次の記事 &rarr;</span>'
                . '<strong style="color:var(--color-accent);font-size:0.95rem;">' . cms_escape_html($nextPost['title']) . '</strong>'
                . '</a>';
        }
        $navHtml = '<nav class="tools-grid" aria-label="前後の記事" style="margin-top:2.5rem;margin-bottom:0;">'
            . implode('', $navParts)
            . '</nav>';
    }

    $updatedHtml = '';
    if (!empty($post['updatedDate']) && $post['updatedDate'] !== $post['pubDate']) {
        $updatedHtml = ' <time datetime="' . cms_escape_html(cms_format_iso_date($post['updatedDate'])) . '">'
            . '（更新日: ' . cms_escape_html(cms_format_jp_date($post['updatedDate'])) . '）</time>';
    }

    $heroHtml = '';
    if (!empty($post['heroImage'])) {
        $heroHtml = ' <img src="' . cms_escape_html($post['heroImage'])
            . '" alt="' . cms_escape_html($post['title'])
            . '" class="hero-image" loading="eager">';
    }

    $ctaCategory = $post['category'];
    if (preg_match('/\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]/', (string)$post['body'], $cm)) {
        $ctaCategory = $cm[1];
    }
    $simCtaHtml = cms_render_simulation_cta_card($ctaCategory);
    $bookPromoHtml = '<aside class="kdp-book-card" aria-label="著書のご案内">'
        . '<div class="kdp-book-cover"><a href="https://www.amazon.co.jp/dp/B0GX2XRKNC/" target="_blank" rel="noopener noreferrer">'
        . '<img src="/images/books/kdp-vol1-cover.jpg" alt="ひとり情シスの「脱ロックイン」実践録 表紙" width="140" height="210" loading="lazy">'
        . '</a></div>'
        . '<div class="kdp-book-body">'
        . '<span class="kdp-badge">著書（Kindle版 980円 ／ Unlimited読み放題対応）</span>'
        . '<h3 class="kdp-title">ひとり情シスの「脱ロックイン」実践録<span>――月額課金に頼らず手組みする、中小企業のAIナレッジ＆堅牢インフラ設計</span></h3>'
        . '<p class="kdp-desc">単一クラウド依存からの冗長化、余剰PCのUbuntu再生、NocoDB＋Geminiによる内製AIポータル、物理インターロック設計まで、現場と経営数字の両面から筋を通した実装記録を1冊に体系化しました。各章末に実務点検リストを収録しています。</p>'
        . '<div class="kdp-actions"><a href="https://www.amazon.co.jp/dp/B0GX2XRKNC/" class="kdp-btn" target="_blank" rel="noopener noreferrer">Amazonで詳細・試し読みを見る</a></div>'
        . '</div></aside>';

    $mainHtml = '<article class="post-article"> <header class="post-header"> <a href="/category/'
        . cms_escape_html($post['category'])
        . '" class="category-badge"> '
        . cms_escape_html($post['categoryLabel'])
        . ' </a> <h1>'
        . cms_escape_html($post['title'])
        . '</h1> <div class="post-meta"> <time datetime="'
        . cms_escape_html(cms_format_iso_date($post['pubDate']))
        . '">公開日: '
        . cms_escape_html(cms_format_jp_date($post['pubDate']))
        . '</time>'
        . $updatedHtml
        . ' </div>'
        . $heroHtml
        . ' </header> '
        . $tocHtml
        . ' <div class="post-body"> '
        . $bodyHtml
        . ' </div> '
        . $bookPromoHtml
        . ' '
        . $simCtaHtml
        . ' '
        . $navHtml
        . ' <aside class="author-box"> <h2>この記事を書いた人</h2> <p> <strong>ギークおじ（ASKD AI Report 編集部）</strong><br>'
        . '大規模基幹システム・ネットワーク基盤の設計構築から、地域交通・商業施設グループ企業の役員・CIOとしてのIT統括・M&amp;A/PMI・BCP策定、現在のインフラ・建設設計関連企業におけるIT戦略・サイバーセキュリティ統括まで、約40年にわたりIT現場と経営の双方に従事。机上の理想論ではなく、現場で無理なく機能し続ける実装を検証・発信しています。'
        . '</p> <p class="author-links"> <a href="/profile">詳しいプロフィール</a> / <a href="https://note.com/ringomagic/" target="_blank" rel="noopener">note</a> </p> </aside> </article>';

    $canonicalUrl = CMS_SITE_URL . '/archives/' . $post['postId'];
    $ldData = array(
        '@context' => 'https://schema.org',
        '@type' => 'BlogPosting',
        'headline' => $post['title'],
        'description' => $post['description'],
        'datePublished' => cms_format_iso_date($post['pubDate']),
        'dateModified' => cms_format_iso_date(!empty($post['updatedDate']) ? $post['updatedDate'] : $post['pubDate']),
        'author' => array(
            '@type' => 'Person',
            'name' => 'ギークおじ',
            'url' => CMS_SITE_URL . '/profile',
        ),
        'publisher' => array(
            '@type' => 'Organization',
            'name' => 'ASKD AI Report',
            'url' => CMS_SITE_URL . '/',
        ),
        'mainEntityOfPage' => array(
            '@type' => 'WebPage',
            '@id' => $canonicalUrl,
        ),
    );
    if (!empty($post['heroImage'])) {
        $ldData['image'] = cms_starts_with($post['heroImage'], 'http')
            ? $post['heroImage']
            : CMS_SITE_URL . '/' . ltrim($post['heroImage'], '/');
    }

    return cms_render_base_layout(array(
        'title' => $post['title'],
        'description' => $post['description'],
        'canonicalPath' => '/archives/' . $post['postId'],
        'ogImage' => $post['heroImage'],
        'jsonLd' => json_encode($ldData, CMS_JSON_FLAGS),
        'mainHtml' => $mainHtml,
    ));
}

function cms_render_top_page($publishedPosts)
{
    $cards = array();
    foreach ($publishedPosts as $post) {
        $cards[] = '<article class="post-card"> <div class="post-card-meta"> <a href="/category/'
            . cms_escape_html($post['category'])
            . '" class="category-badge"> '
            . cms_escape_html($post['categoryLabel'])
            . ' </a> <time datetime="'
            . cms_escape_html(cms_format_iso_date($post['pubDate']))
            . '"> '
            . cms_escape_html(cms_format_jp_date($post['pubDate']))
            . ' </time> </div> <h3 class="post-card-title"> <a href="/archives/'
            . cms_escape_html($post['postId'])
            . '">'
            . cms_escape_html($post['title'])
            . '</a> </h3> <p class="post-card-desc">'
            . cms_escape_html($post['description'])
            . '</p> </article>';
    }

    $mainHtml = '<section class="hero-section"> <span class="hero-eyebrow">実践型エンタープライズ・中小企業DXメディア</span> <h1>現場・経営・未来を結ぶ、持続可能なIT実装の記録</h1> <p>'
        . '約40年にわたる大規模ITインフラ構築・交通IC決済システム運用・企業役員（CIO）としての経営実務経験をもとに、中小企業の現場DX、生成AI・自律型AI基盤、そして破綻しないシステム運用とガバナンス設計を検証・発信します。'
        . '</p> </section> <section aria-labelledby="heading-tools"> <h2 id="heading-tools" class="section-heading">注目コンテンツ・実務リソース</h2> <div class="tools-grid"> <a href="/sim" class="tool-card"> <div> <span class="tool-card-badge">インタラクティブ試算・検証ラボ</span> <h3>ITコスト・投資回収・AI基盤シミュレーター集</h3> <p>クラウド課金と自社基盤の5年総コスト（TCO）比較、セキュリティ優先度診断、業務改善ROI試算など、現場と経営の意思決定を支える試算ツールを公開しています。</p> </div> <span class="tool-card-link">試算・検証ラボを開く &rarr;</span> </a> <a href="/sim#templates-section" class="tool-card"> <div> <span class="tool-card-badge">実務規程・導入テンプレート</span> <h3>社内AI利用規程・セキュリティ点検ひな形集</h3> <p>中小企業のひとり情シスや管理部門がそのまま自社用に編集して使える、生成AI利用規程・セキュリティ点検表・稟議試算シート等の実務文書パッケージです。</p> </div> <span class="tool-card-link">実務リソース一覧を見る &rarr;</span> </a> <a href="/profile" class="tool-card"> <div> <span class="tool-card-badge">E-E-A-T / 運営者情報</span> <h3>技術の現場と経営を歩き続けて — 約40年の実務</h3> <p>大規模基幹システム・地域交通系IC決済から企業のIT戦略・セキュリティ統括・AI実装まで携わってきた運営者「ギークおじ」の経歴と運営方針。</p> </div> <span class="tool-card-link">運営者プロフィールを見る &rarr;</span> </a> </div> </section> <section aria-labelledby="heading-categories"> <h2 id="heading-categories" class="section-heading">カテゴリーから探す</h2> <div class="category-nav-grid"> <a href="/category/dx-practice" class="category-nav-card"> <strong>現場DX実践記</strong> <span>業務プロセス改善・SaaS導入・現場定着の実践知</span> </a> <a href="/category/tech-infra" class="category-nav-card"> <strong>テクニカル・AI基盤</strong> <span>生成AI検証・クラウド基盤・自律型AI決済アーキテクチャ</span> </a> <a href="/category/business-governance" class="category-nav-card"> <strong>経営・ガバナンス</strong> <span>IT投資判断・セキュリティ・BCP・経営ガバナンス</span> </a> </div> </section> <section aria-labelledby="heading-latest"> <h2 id="heading-latest" class="section-heading">最新記事一覧</h2> <div class="post-list"> '
        . implode('', $cards)
        . ' </div> </section>';

    return cms_render_base_layout(array(
        'title' => 'ASKD AI Report',
        'canonicalPath' => '/',
        'mainHtml' => $mainHtml,
    ));
}

function cms_render_category_page($catSlug, $catLabel, $catPosts)
{
    $cards = array();
    foreach ($catPosts as $post) {
        $cards[] = '<article class="post-card"> <div class="post-card-meta"> <span class="category-badge">'
            . cms_escape_html($catLabel)
            . '</span> <time datetime="'
            . cms_escape_html(cms_format_iso_date($post['pubDate']))
            . '"> '
            . cms_escape_html(cms_format_jp_date($post['pubDate']))
            . ' </time> </div> <h2 class="post-card-title"> <a href="/archives/'
            . cms_escape_html($post['postId'])
            . '">'
            . cms_escape_html($post['title'])
            . '</a> </h2> <p class="post-card-desc">'
            . cms_escape_html($post['description'])
            . '</p> </article>';
    }

    $listHtml = !empty($cards)
        ? '<div class="post-list"> ' . implode('', $cards) . ' </div>'
        : '<p>現在、このカテゴリーには公開中の記事がありません。</p>';

    $mainHtml = '<section class="page-article"> <header class="page-header"> <span class="hero-eyebrow">Category Archive</span> <h1>'
        . cms_escape_html($catLabel)
        . '</h1> <p>全 ' . count($catPosts) . ' 件の記事</p> </header> '
        . $listHtml
        . ' </section>';

    return cms_render_base_layout(array(
        'title' => 'カテゴリー：' . $catLabel,
        'description' => 'ASKD AI Reportの「' . $catLabel . '」に関する検証レポート・実践記事一覧です。',
        'canonicalPath' => '/category/' . $catSlug,
        'mainHtml' => $mainHtml,
    ));
}

function cms_sync_htaccess_410($draftPostIds)
{
    $htaccessPath = CMS_ROOT_DIR . '/.htaccess';
    if (!file_exists($htaccessPath)) {
        return;
    }
    $content = (string)@file_get_contents($htaccessPath);
    if ($content === '') {
        return;
    }

    $safeIds = array();
    foreach ($draftPostIds as $id) {
        $clean = preg_replace('/[^0-9A-Za-z_-]/', '', (string)$id);
        if ($clean !== '') {
            $safeIds[] = $clean;
        }
    }
    sort($safeIds);

    $ruleLine = !empty($safeIds)
        ? 'RewriteRule ^archives/(' . implode('|', $safeIds) . ')/?$ - [G,L]'
        : '# (現在 410 Gone 対象の下書き記事はありません)';

    $replacementBlock = "# BEGIN_CMS_410_RULES\n" . $ruleLine . "\n# END_CMS_410_RULES";

    if (preg_match('/# BEGIN_CMS_410_RULES[\s\S]*?# END_CMS_410_RULES/', $content)) {
        $updated = preg_replace('/# BEGIN_CMS_410_RULES[\s\S]*?# END_CMS_410_RULES/', $replacementBlock, $content);
    } else {
        $updated = preg_replace(
            '/RewriteRule \^archives\/\([0-9|]+\)\/\?\$ - \[G,L\]/',
            $replacementBlock,
            $content
        );
    }

    if ($updated !== null && $updated !== $content) {
        @file_put_contents($htaccessPath, $updated, LOCK_EX);
    }
}

function cms_rebuild_all_static_files()
{
    $data = cms_list_all_posts();
    $allPosts = $data['posts'];
    $publishedPosts = array();
    $draftIds = array();

    foreach ($allPosts as $p) {
        if ($p['draft']) {
            $draftIds[] = $p['postId'];
        } else {
            $publishedPosts[] = $p;
        }
    }

    $archivesDir = CMS_ROOT_DIR . '/archives';
    $categoryDir = CMS_ROOT_DIR . '/category';
    if (!is_dir($archivesDir)) {
        @mkdir($archivesDir, 0755, true);
    }
    if (!is_dir($categoryDir)) {
        @mkdir($categoryDir, 0755, true);
    }

    // 1. 下書き（410 Gone）記事の古いHTMLが存在すれば削除
    foreach ($draftIds as $dId) {
        $staleHtml = $archivesDir . '/' . $dId . '.html';
        if (file_exists($staleHtml)) {
            @unlink($staleHtml);
        }
    }

    // 2. 公開記事の個別HTML生成 (前後記事ナビ付き)
    $pubCount = count($publishedPosts);
    for ($i = 0; $i < $pubCount; $i++) {
        $post = $publishedPosts[$i];
        $nextPost = ($i > 0) ? $publishedPosts[$i - 1] : null; // 新しい記事
        $prevPost = ($i + 1 < $pubCount) ? $publishedPosts[$i + 1] : null; // 古い記事
        $articleHtml = cms_render_article_page($post, $prevPost, $nextPost);
        @file_put_contents($archivesDir . '/' . $post['postId'] . '.html', $articleHtml, LOCK_EX);
    }

    // 3. トップページ (index.html) 再生成
    $topHtml = cms_render_top_page($publishedPosts);
    @file_put_contents(CMS_ROOT_DIR . '/index.html', $topHtml, LOCK_EX);

    // 4. カテゴリ一覧ページ (category/{slug}.html) 再生成
    $categories = cms_get_categories();
    foreach ($categories as $slug => $catInfo) {
        $catPosts = array();
        foreach ($publishedPosts as $p) {
            if ($p['category'] === $slug) {
                $catPosts[] = $p;
            }
        }
        $catHtml = cms_render_category_page($slug, $catInfo['label'], $catPosts);
        @file_put_contents($categoryDir . '/' . $slug . '.html', $catHtml, LOCK_EX);
    }

    // 5. サイトマップ (sitemap-0.xml / sitemap.xml / sitemap-index.xml) 再生成
    $urls = array(CMS_SITE_URL . '/');
    $ascPublished = $publishedPosts;
    usort($ascPublished, function ($a, $b) {
        return strcmp((string)$a['postId'], (string)$b['postId']);
    });
    foreach ($ascPublished as $p) {
        $urls[] = CMS_SITE_URL . '/archives/' . $p['postId'];
    }
    $catSlugs = array_keys($categories);
    sort($catSlugs);
    foreach ($catSlugs as $cSlug) {
        $urls[] = CMS_SITE_URL . '/category/' . $cSlug;
    }
    $urls[] = CMS_SITE_URL . '/contact';
    $urls[] = CMS_SITE_URL . '/privacy';
    $urls[] = CMS_SITE_URL . '/profile';
    $urls[] = CMS_SITE_URL . '/sim';
    $urls[] = CMS_SITE_URL . '/sim/backoffice-roi';
    $urls[] = CMS_SITE_URL . '/sim/cloud-tco';
    $urls[] = CMS_SITE_URL . '/sim/security-governance';
    $urls[] = CMS_SITE_URL . '/simulation';

    $urlNodes = array();
    foreach ($urls as $u) {
        $urlNodes[] = '<url><loc>' . cms_escape_html($u) . '</loc></url>';
    }
    $sitemapXml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">'
        . implode('', $urlNodes)
        . '</urlset>';

    $sitemapIndexXml = '<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>'
        . CMS_SITE_URL . '/sitemap-0.xml</loc></sitemap></sitemapindex>';

    @file_put_contents(CMS_ROOT_DIR . '/sitemap-0.xml', $sitemapXml, LOCK_EX);
    @file_put_contents(CMS_ROOT_DIR . '/sitemap.xml', $sitemapXml, LOCK_EX);
    @file_put_contents(CMS_ROOT_DIR . '/sitemap-index.xml', $sitemapIndexXml, LOCK_EX);

    // 6. .htaccess の 410 Gone ルール同期
    cms_sync_htaccess_410($draftIds);

    return array(
        'publishedCount' => count($publishedPosts),
        'draftCount' => count($draftIds),
        'totalCount' => count($allPosts),
    );
}

// ============================================================================
// 9. API エンドポイント処理 (?api=...)
// ============================================================================
function cms_read_json_input()
{
    $raw = @file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return array();
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : array();
}

if (isset($_GET['api'])) {
    try {
        cms_init_session();
        $api = (string)$_GET['api'];
        $method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
        $authConfig = cms_load_auth_config();

        // 1. GET ?api=state
        if ($api === 'state') {
            $data = cms_list_all_posts();
            $publishedCount = 0;
            $draftCount = 0;
            foreach ($data['posts'] as $p) {
                if ($p['draft']) {
                    $draftCount++;
                } else {
                    $publishedCount++;
                }
            }
            cms_send_json(array(
                'ok' => true,
                'authenticated' => cms_is_authenticated(),
                'csrf_token' => $_SESSION['csrf_token'],
                'user' => $authConfig['user'],
                'is_default_password' => !empty($authConfig['is_default']),
                'categories' => cms_get_categories(),
                'nextPostId' => $data['nextPostId'],
                'stats' => array(
                    'total' => count($data['posts']),
                    'published' => $publishedCount,
                    'draft' => $draftCount,
                ),
                'posts' => $data['posts'],
            ));
        }

        // 2. POST ?api=login
        if ($api === 'login') {
            if ($method !== 'POST') {
                cms_send_json(array('ok' => false, 'error' => 'POSTメソッドで送信してください。'), 405);
            }
            $input = cms_read_json_input();
            $loginUser = isset($input['user']) ? trim((string)$input['user']) : '';
            $loginPass = isset($input['password']) ? (string)$input['password'] : '';

            $userOk = in_array($loginUser, $authConfig['allowed_users'], true);
            $passOk = password_verify($loginPass, $authConfig['hash']);

            if (!$userOk || !$passOk) {
                usleep(300000); // ブルートフォース遅延
                cms_send_json(array('ok' => false, 'error' => 'ログインIDまたはパスワードが正しくありません。'), 401);
            }

            @session_regenerate_id(true);
            $_SESSION['cms_authenticated'] = true;
            $_SESSION['cms_user'] = $loginUser;
            cms_send_json(array(
                'ok' => true,
                'authenticated' => true,
                'csrf_token' => $_SESSION['csrf_token'],
                'is_default_password' => !empty($authConfig['is_default']),
            ));
        }

        // 3. POST ?api=logout
        if ($api === 'logout') {
            $_SESSION = array();
            @session_destroy();
            cms_send_json(array('ok' => true, 'authenticated' => false));
        }

        // 以降の更新系APIはすべて POST + 認証済み + CSRFトークン必須
        if ($method !== 'POST') {
            cms_send_json(array('ok' => false, 'error' => '不正なHTTPメソッドです（POSTのみ許可）。'), 405);
        }
        if (!cms_is_authenticated()) {
            cms_send_json(array('ok' => false, 'error' => 'セッションの有効期限が切れました。再度ログインしてください。'), 401);
        }
        $input = cms_read_json_input();
        $csrfToken = isset($input['csrf_token']) ? (string)$input['csrf_token'] : '';
        if (!cms_verify_csrf($csrfToken)) {
            cms_send_json(array('ok' => false, 'error' => 'CSRFトークン検証に失敗しました。画面を再読み込みしてください。'), 403);
        }

        // 4. POST ?api=change_password
        if ($api === 'change_password') {
            $currentPass = isset($input['current_password']) ? (string)$input['current_password'] : '';
            $newPass = isset($input['new_password']) ? (string)$input['new_password'] : '';
            if (!password_verify($currentPass, $authConfig['hash'])) {
                cms_send_json(array('ok' => false, 'error' => '現在のパスワードが一致しません。'), 400);
            }
            if (strlen($newPass) < 8) {
                cms_send_json(array('ok' => false, 'error' => '新しいパスワードは8文字以上で設定してください。'), 400);
            }
            $newConfig = array(
                'user' => $authConfig['user'],
                'hash' => password_hash($newPass, PASSWORD_DEFAULT),
                'is_default' => false,
                'updated_at' => date('c'),
            );
            cms_save_auth_config($newConfig);
            cms_send_json(array('ok' => true, 'message' => 'パスワードを変更しました。', 'is_default_password' => false));
        }

        // 5. POST ?api=save (記事の新規作成・更新 & 全公開HTML即時再生成)
        if ($api === 'save') {
            $rawId = isset($input['postId']) ? (string)$input['postId'] : (isset($input['slug']) ? (string)$input['slug'] : '');
            $postId = preg_replace('/[^0-9A-Za-z_-]/', '', trim($rawId));
            if ($postId === '') {
                cms_send_json(array('ok' => false, 'error' => '記事ID（スラッグ）を入力してください。'), 400);
            }
            $title = isset($input['title']) ? trim((string)$input['title']) : '';
            if ($title === '') {
                cms_send_json(array('ok' => false, 'error' => '記事タイトルを入力してください。'), 400);
            }

            // PII ガードレール検査
            $piiHits = cms_scan_for_pii(
                $title . "\n"
                . (isset($input['description']) ? $input['description'] : '') . "\n"
                . (isset($input['body']) ? $input['body'] : '')
            );
            if (!empty($piiHits)) {
                cms_send_json(array(
                    'ok' => false,
                    'error' => 'PII（個人名・特定企業名）保護ガードレールにより保存をブロックしました。検出ワード: ' . implode(', ', $piiHits),
                ), 400);
            }

            // 既存ファイルの世代バックアップ
            $backupFile = cms_create_backup($postId, 'update');

            $mdContent = cms_serialize_markdown(array(
                'postId' => $postId,
                'title' => $title,
                'description' => isset($input['description']) ? $input['description'] : '',
                'pubDate' => isset($input['pubDate']) ? $input['pubDate'] : date('Y-m-d'),
                'updatedDate' => isset($input['updatedDate']) ? $input['updatedDate'] : '',
                'category' => isset($input['category']) ? $input['category'] : 'dx-practice',
                'heroImage' => isset($input['heroImage']) ? $input['heroImage'] : '',
                'tags' => isset($input['tags']) ? $input['tags'] : array(),
                'draft' => !empty($input['draft']) || (isset($input['status']) && $input['status'] === 'draft'),
                'body' => isset($input['body']) ? $input['body'] : '',
            ));

            $targetMdPath = CMS_CONTENT_DIR . '/post-' . $postId . '.md';
            if (@file_put_contents($targetMdPath, $mdContent, LOCK_EX) === false) {
                cms_send_json(array('ok' => false, 'error' => 'Markdownファイルの書き込みに失敗しました。'), 500);
            }

            $rebuildStats = cms_rebuild_all_static_files();
            cms_send_json(array(
                'ok' => true,
                'postId' => $postId,
                'backup' => $backupFile,
                'rebuild' => $rebuildStats,
                'message' => '記事「post-' . $postId . '.md」を保存し、公開HTML・一覧・サイトマップを即時更新しました。',
            ));
        }

        // 6. POST ?api=toggle_status (公開 ⇄ 下書き・410 ワンクリック切り替え)
        if ($api === 'toggle_status') {
            $postId = preg_replace('/[^0-9A-Za-z_-]/', '', isset($input['postId']) ? (string)$input['postId'] : '');
            $targetMdPath = CMS_CONTENT_DIR . '/post-' . $postId . '.md';
            if ($postId === '' || !file_exists($targetMdPath)) {
                cms_send_json(array('ok' => false, 'error' => '対象の記事ファイルが見つかりません。'), 404);
            }
            $parsed = cms_parse_markdown_file($targetMdPath);
            if ($parsed === null) {
                cms_send_json(array('ok' => false, 'error' => '記事の読み込みに失敗しました。'), 500);
            }

            cms_create_backup($postId, 'status');
            $nextDraft = isset($input['draft']) ? (bool)$input['draft'] : !$parsed['draft'];
            $parsed['draft'] = $nextDraft;
            $mdContent = cms_serialize_markdown($parsed);
            @file_put_contents($targetMdPath, $mdContent, LOCK_EX);

            $rebuildStats = cms_rebuild_all_static_files();
            cms_send_json(array(
                'ok' => true,
                'postId' => $postId,
                'draft' => $nextDraft,
                'rebuild' => $rebuildStats,
                'message' => $nextDraft
                    ? '記事 #' . $postId . ' を下書き（410 Gone）に変更し、一覧・サイトマップから除外しました。'
                    : '記事 #' . $postId . ' を公開状態に変更し、HTMLとサイトマップを再生成しました。',
            ));
        }

        // 7. POST ?api=delete (backups/ へ退避して削除 & HTML再生成)
        if ($api === 'delete') {
            $postId = preg_replace('/[^0-9A-Za-z_-]/', '', isset($input['postId']) ? (string)$input['postId'] : '');
            $targetMdPath = CMS_CONTENT_DIR . '/post-' . $postId . '.md';
            if ($postId === '' || !file_exists($targetMdPath)) {
                cms_send_json(array('ok' => false, 'error' => '削除対象の記事が見つかりません。'), 404);
            }

            $backupName = cms_create_backup($postId, 'deleted');
            @unlink($targetMdPath);
            $htmlPath = CMS_ROOT_DIR . '/archives/' . $postId . '.html';
            if (file_exists($htmlPath)) {
                @unlink($htmlPath);
            }

            $rebuildStats = cms_rebuild_all_static_files();
            cms_send_json(array(
                'ok' => true,
                'postId' => $postId,
                'backup' => $backupName,
                'rebuild' => $rebuildStats,
                'message' => '記事 #' . $postId . ' を backups/' . $backupName . ' へ退避し、公開一覧・サイトマップを更新しました。',
            ));
        }

        // 8. POST ?api=upload_image (画像アップロード -> /images/posts/)
        if ($api === 'upload_image') {
            $base64 = isset($input['base64']) ? (string)$input['base64'] : '';
            $origName = isset($input['filename']) ? (string)$input['filename'] : 'image.png';
            if ($base64 === '') {
                cms_send_json(array('ok' => false, 'error' => '画像データが空です。'), 400);
            }
            $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
            $allowedExts = array('png', 'jpg', 'jpeg', 'webp', 'svg', 'gif');
            if (!in_array($ext, $allowedExts, true)) {
                $ext = 'png';
            }
            $base = preg_replace('/[^a-zA-Z0-9_-]+/', '-', pathinfo($origName, PATHINFO_FILENAME));
            $base = trim($base, '-');
            if ($base === '') {
                $base = 'img';
            }
            $base = substr(strtolower($base), 0, 40);
            $safeFilename = date('Ymd-His') . '-' . $base . '.' . $ext;

            $uploadDir = CMS_ROOT_DIR . '/images/posts';
            if (!is_dir($uploadDir)) {
                @mkdir($uploadDir, 0755, true);
            }
            $bin = base64_decode($base64, true);
            if ($bin === false) {
                cms_send_json(array('ok' => false, 'error' => 'Base64デコードに失敗しました。'), 400);
            }
            @file_put_contents($uploadDir . '/' . $safeFilename, $bin, LOCK_EX);
            cms_send_json(array(
                'ok' => true,
                'publicPath' => '/images/posts/' . $safeFilename,
                'bytes' => strlen($bin),
            ));
        }

        // 9. POST ?api=rebuild_all (全HTML・サイトマップ一括再生成)
        if ($api === 'rebuild_all') {
            $rebuildStats = cms_rebuild_all_static_files();
            cms_send_json(array(
                'ok' => true,
                'rebuild' => $rebuildStats,
                'message' => '全公開HTML・トップページ・カテゴリ一覧・サイトマップ・.htaccess を再生成しました。',
            ));
        }

        cms_send_json(array('ok' => false, 'error' => '未定義のAPIエンドポイントです: ' . $api), 404);
    } catch (Exception $e) {
        cms_send_json(array('ok' => false, 'error' => $e->getMessage()), 500);
    }
}

// ============================================================================
// 10. 管理画面 HTML / CSS / JS (ログイン画面 + 記事管理ダッシュボード)
// ============================================================================
cms_init_session();
if (!headers_sent()) {
    header('Content-Type: text/html; charset=UTF-8');
    header('Cache-Control: no-cache, no-store, must-revalidate, max-age=0');
}
?>
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="text-scale" content="scale">
  <meta name="robots" content="noindex, nofollow">
  <title>ASKD AI Report — サーバー管理コンソール (Sakura CMS)</title>
  <style>
    :root {
      color-scheme: light;
      /* 3色パレット統一: 左 #E7E7E7 / 中央 #3F3F3E / 右 #D1D0CD */
      --bg: #e7e7e7;
      --surface: #f3f3f1;
      --surface-muted: #d1d0cd;
      --surface-dark: #3f3f3e;
      --border: #787774;
      --text: #242423;
      --text-muted: #4a4a48;
      --accent: #3f3f3e;
      --accent-hover: #242423;
      --accent-bg: #d1d0cd;
      --success: #047857;
      --success-bg: #ecfdf5;
      --warn: #b45309;
      --warn-bg: #fffbeb;
      --danger: #b91c1c;
      --danger-bg: #fef2f2;
      --font-sans: "Hiragino Kaku Gothic ProN", "Hiragino Sans", "BIZ UDPGothic", "Meiryo", -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100dvh;
      font-family: var(--font-sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      display: flex;
      flex-direction: column;
    }

    /* Native Modal Dialog Best Practices (Prevent Page Scroll Under Modal Dialog) */
    dialog:modal {
      overscroll-behavior: contain;
    }

    dialog::backdrop {
      overflow: hidden;
      overscroll-behavior: contain;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(2px);
    }

    dialog {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0;
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.28);
      max-width: min(96vw, 68rem);
      width: 100%;
    }

    dialog.dialog-sm {
      max-width: min(92vw, 28rem);
    }

    /* Header */
    .cms-header {
      background: var(--surface-dark);
      color: #f8fafc;
      padding: 0.75rem 1.25rem;
      border-bottom: 3px solid #2b6cb0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
      position: sticky;
      top: 0;
      z-index: 40;
    }

    .cms-brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .cms-badge {
      background: #2b6cb0;
      color: #fff;
      font-weight: 700;
      font-size: 0.75rem;
      padding: 0.2rem 0.55rem;
      border-radius: 4px;
      letter-spacing: 0.04em;
    }

    .cms-title {
      font-size: 1.05rem;
      font-weight: 700;
      margin: 0;
    }

    .cms-actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    /* Warning Banner */
    .warn-banner {
      background: var(--warn-bg);
      border-bottom: 1px solid #fcd34d;
      color: #92400e;
      padding: 0.6rem 1.25rem;
      font-size: 0.88rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      font-family: inherit;
      font-size: 0.86rem;
      font-weight: 600;
      padding: 0.48rem 0.9rem;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      cursor: pointer;
      text-decoration: none;
      transition: background 0.15s, border-color 0.15s;
    }

    .btn:hover {
      background: var(--surface-muted);
      border-color: #94a3b8;
    }

    .btn-primary {
      background: var(--accent);
      color: #ffffff;
      border-color: var(--accent);
    }

    .btn-primary:hover {
      background: var(--accent-hover);
      border-color: var(--accent-hover);
    }

    .btn-success {
      background: var(--success);
      color: #ffffff;
      border-color: var(--success);
    }

    .btn-success:hover {
      background: #047857;
    }

    .btn-danger {
      background: var(--danger-bg);
      color: var(--danger);
      border-color: #fca5a5;
    }

    .btn-danger:hover {
      background: var(--danger);
      color: #ffffff;
    }

    .btn-ghost-dark {
      background: rgba(255, 255, 255, 0.1);
      color: #f8fafc;
      border-color: rgba(255, 255, 255, 0.22);
    }

    .btn-ghost-dark:hover {
      background: rgba(255, 255, 255, 0.2);
    }

    /* Login Card */
    .login-wrap {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
    }

    .login-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 4px solid var(--accent);
      border-radius: 8px;
      padding: 2rem;
      width: 100%;
      max-width: 26rem;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.08);
    }

    .login-card h2 {
      margin: 0 0 0.35rem 0;
      color: var(--accent);
      font-size: 1.25rem;
    }

    .login-card p {
      margin: 0 0 1.25rem 0;
      font-size: 0.86rem;
      color: var(--text-muted);
    }

    /* Main Container */
    .cms-main {
      max-width: 1200px;
      width: 100%;
      margin: 0 auto;
      padding: 1.25rem;
      flex: 1;
    }

    /* Stats & Filter Toolbar */
    .stats-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
      gap: 0.85rem;
      margin-bottom: 1.15rem;
    }

    .stat-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.9rem 1.15rem;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }

    .stat-label {
      font-size: 0.84rem;
      color: var(--text-muted);
      font-weight: 600;
    }

    .stat-value {
      font-size: 1.45rem;
      font-weight: 700;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }

    .toolbar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.85rem 1rem;
      margin-bottom: 1rem;
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: center;
      justify-content: space-between;
    }

    .toolbar-filters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
      align-items: center;
      flex: 1;
    }

    input[type="text"],
    input[type="password"],
    input[type="date"],
    input[type="search"],
    select,
    textarea {
      font-family: inherit;
      font-size: 0.9rem;
      padding: 0.48rem 0.7rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--surface);
      color: var(--text);
    }

    input:focus, select:focus, textarea:focus {
      outline: 2px solid #2b6cb0;
      outline-offset: 1px;
      border-color: #2b6cb0;
    }

    /* Responsive Table */
    .table-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow-x: auto;
    }

    table.cms-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }

    .cms-table th,
    .cms-table td {
      padding: 0.75rem 0.9rem;
      border-bottom: 1px solid #e2e8f0;
      text-align: left;
      vertical-align: middle;
    }

    .cms-table th {
      background: var(--surface-muted);
      color: var(--accent);
      font-weight: 700;
      white-space: nowrap;
    }

    .cms-table tr:hover td {
      background: #f8fafc;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .status-published {
      background: var(--success-bg);
      color: var(--success);
      border: 1px solid #a7f3d0;
    }

    .status-draft {
      background: var(--warn-bg);
      color: var(--warn);
      border: 1px solid #fde68a;
    }

    .cat-pill {
      display: inline-block;
      background: var(--accent-bg);
      color: var(--accent);
      font-size: 0.76rem;
      font-weight: 600;
      padding: 0.18rem 0.55rem;
      border-radius: 4px;
      white-space: nowrap;
    }

    .num-col {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    /* Dialog Inner Layout */
    .dialog-header {
      padding: 0.9rem 1.25rem;
      background: var(--surface-dark);
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }

    .dialog-header h2 {
      margin: 0;
      font-size: 1.05rem;
    }

    .dialog-body {
      padding: 1.25rem;
      max-height: 76dvh;
      overflow-y: auto;
    }

    .dialog-footer {
      padding: 0.85rem 1.25rem;
      background: var(--surface-muted);
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }

    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      gap: 0.85rem;
      margin-bottom: 0.85rem;
    }

    .form-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      margin-bottom: 0.75rem;
    }

    .form-field label {
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text);
    }

    .editor-split {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 1rem;
      margin-top: 0.5rem;
    }

    textarea.md-textarea {
      width: 100%;
      min-height: 22rem;
      font-family: var(--font-mono);
      font-size: 0.88rem;
      line-height: 1.65;
      resize: vertical;
    }

    .preview-pane {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 1rem;
      background: var(--surface-muted);
      min-height: 22rem;
      max-height: 28rem;
      overflow-y: auto;
      font-size: 0.9rem;
      line-height: 1.75;
    }

    .preview-pane h2 {
      font-size: 1.15rem;
      color: var(--accent);
      border-left: 4px solid var(--accent);
      padding-left: 0.5rem;
    }

    .toast-bar {
      position: fixed;
      bottom: 1.25rem;
      right: 1.25rem;
      background: var(--surface-dark);
      color: #ffffff;
      padding: 0.75rem 1.15rem;
      border-radius: 8px;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25);
      font-size: 0.88rem;
      font-weight: 600;
      z-index: 100;
      display: none;
    }

    .hidden {
      display: none !important;
    }
  </style>
</head>
<body>
  <header class="cms-header">
    <div class="cms-brand">
      <span class="cms-badge">SAKURA CMS</span>
      <h1 class="cms-title">ASKD AI Report サーバー常駐型・記事管理＆即時公開コンソール</h1>
    </div>
    <div class="cms-actions" id="headerActions">
      <a href="/" target="_blank" rel="noopener" class="btn btn-ghost-dark">🌐 公開サイトを開く</a>
      <button type="button" class="btn btn-ghost-dark hidden" id="btnRebuildAll">🔄 全HTML再生成</button>
      <button type="button" class="btn btn-ghost-dark hidden" id="btnOpenPassword">🔑 パスワード変更</button>
      <button type="button" class="btn btn-ghost-dark hidden" id="btnLogout">ログアウト</button>
    </div>
  </header>

  <div class="warn-banner hidden" id="defaultPwBanner">
    <span>⚠️ 現在初期パスワードが設定されています。セキュリティ保護のため、右上の「🔑 パスワード変更」ボタンから新しいパスワードへ変更してください。</span>
    <button type="button" class="btn" id="btnBannerChangePw">🔑 今すぐ変更する</button>
  </div>

  <!-- ログイン画面 -->
  <div class="login-wrap hidden" id="loginView">
    <form class="login-card" id="loginForm">
      <h2>管理コンソール ログイン</h2>
      <p>ASKD AI Report (askd-ai.com) の記事作成・編集・即時HTML公開を行います。</p>
      <div class="form-field">
        <label for="loginUser">ログインID</label>
        <input type="text" id="loginUser" name="username" autocomplete="username" value="askd-ai.com" required>
      </div>
      <div class="form-field">
        <label for="loginPass">パスワード</label>
        <input type="password" id="loginPass" name="password" autocomplete="current-password" required autofocus>
      </div>
      <div id="loginError" style="color:var(--danger);font-size:0.84rem;margin-bottom:0.75rem;"></div>
      <button type="submit" class="btn btn-primary" style="width:100%;padding:0.65rem;">ログイン</button>
    </form>
  </div>

  <!-- ダッシュボード画面 -->
  <main class="cms-main hidden" id="dashboardView">
    <div class="stats-row">
      <div class="stat-card">
        <span class="stat-label">総記事数 (Markdown)</span>
        <span class="stat-value" id="statTotal">0</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">公開中 (200 OK / Sitemap収録)</span>
        <span class="stat-value" style="color:var(--success);" id="statPublished">0</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">下書き・退避 (410 Gone)</span>
        <span class="stat-value" style="color:var(--warn);" id="statDraft">0</span>
      </div>
    </div>

    <div class="toolbar">
      <div class="toolbar-filters">
        <input type="search" id="searchInput" placeholder="タイトル・ID・本文キーワード検索..." style="min-width:16rem;flex:1;">
        <select id="categoryFilter" aria-label="カテゴリ絞り込み">
          <option value="all">すべてのカテゴリ</option>
          <option value="dx-practice">現場DX実践記</option>
          <option value="tech-infra">テクニカル・AI基盤</option>
          <option value="business-governance">経営・ガバナンス</option>
        </select>
        <select id="statusFilter" aria-label="公開状態絞り込み">
          <option value="all">すべてのステータス</option>
          <option value="published">公開中のみ</option>
          <option value="draft">下書き・410のみ</option>
        </select>
      </div>
      <button type="button" class="btn btn-primary" id="btnNewPost">＋ 新規記事を作成</button>
    </div>

    <div class="table-card">
      <table class="cms-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>ステータス</th>
            <th>タイトル</th>
            <th>カテゴリ</th>
            <th>公開日</th>
            <th>文字数</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="postsTableBody"></tbody>
      </table>
    </div>
  </main>

  <!-- 記事作成・編集モーダル (<dialog>) -->
  <dialog id="editorDialog" aria-labelledby="editorDialogTitle">
    <div class="dialog-header">
      <h2 id="editorDialogTitle">記事の編集</h2>
      <button type="button" class="btn btn-ghost-dark" id="btnCloseEditor">✕ 閉じる</button>
    </div>
    <form id="editorForm" class="dialog-body">
      <div class="form-grid">
        <div class="form-field">
          <label for="fPostId">記事ID / スラッグ (/archives/[ID])</label>
          <input type="text" id="fPostId" required>
        </div>
        <div class="form-field">
          <label for="fCategory">カテゴリ</label>
          <select id="fCategory">
            <option value="dx-practice">現場DX実践記 (dx-practice)</option>
            <option value="tech-infra">テクニカル・AI基盤 (tech-infra)</option>
            <option value="business-governance">経営・ガバナンス (business-governance)</option>
          </select>
        </div>
        <div class="form-field">
          <label for="fPubDate">公開日</label>
          <input type="date" id="fPubDate" required>
        </div>
        <div class="form-field">
          <label for="fUpdatedDate">更新日 (任意)</label>
          <input type="date" id="fUpdatedDate">
        </div>
        <div class="form-field">
          <label for="fStatus">公開ステータス</label>
          <select id="fStatus">
            <option value="published">🟢 公開中 (HTML＆サイトマップ即時出力)</option>
            <option value="draft">🟠 下書き・非公開 (.htaccess 410 Gone)</option>
          </select>
        </div>
      </div>

      <div class="form-field">
        <label for="fTitle">記事タイトル</label>
        <input type="text" id="fTitle" required placeholder="記事タイトルを入力...">
      </div>

      <div class="form-field">
        <label for="fDescription">メタディスクリプション (空欄時は本文から自動生成)</label>
        <input type="text" id="fDescription" placeholder="検索結果や一覧カードに表示される要約文（120〜140文字目安）">
      </div>

      <div class="form-grid">
        <div class="form-field">
          <label for="fHeroImage">アイキャッチ画像パス (heroImage)</label>
          <div style="display:flex;gap:0.4rem;">
            <input type="text" id="fHeroImage" style="flex:1;" placeholder="/images/posts/...">
            <label class="btn" style="margin:0;">
              📷 画像追加
              <input type="file" id="fImageUpload" accept="image/*" style="display:none;">
            </label>
          </div>
        </div>
        <div class="form-field">
          <label for="fTags">タグ (カンマ区切り・任意)</label>
          <input type="text" id="fTags" placeholder="生成AI, 現場DX, セキュリティ">
        </div>
      </div>

      <div class="editor-split">
        <div class="form-field" style="margin-bottom:0;">
          <label for="fBody">Markdown / HTML 本文 (<span id="charCountLabel">0</span> 文字)</label>
          <textarea id="fBody" class="md-textarea" placeholder="## 見出し&#10;&#10;本文を入力..."></textarea>
        </div>
        <div class="form-field" style="margin-bottom:0;">
          <label>プレビュー</label>
          <div class="preview-pane" id="previewPane"></div>
        </div>
      </div>
    </form>
    <div class="dialog-footer">
      <div>
        <button type="button" class="btn btn-danger hidden" id="btnDeleteInModal">🗑 削除（backupsへ退避）</button>
      </div>
      <div style="display:flex;gap:0.5rem;">
        <button type="button" class="btn" id="btnCancelEditor">キャンセル</button>
        <button type="button" class="btn btn-primary" id="btnSavePost">💾 保存して公開HTMLを即時更新</button>
      </div>
    </div>
  </dialog>

  <!-- パスワード変更モーダル (<dialog>) -->
  <dialog id="passwordDialog" class="dialog-sm" aria-labelledby="passwordDialogTitle">
    <div class="dialog-header">
      <h2 id="passwordDialogTitle">🔑 管理者パスワードの変更</h2>
      <button type="button" class="btn btn-ghost-dark" id="btnClosePw">✕</button>
    </div>
    <form id="passwordForm" class="dialog-body">
      <div class="form-field">
        <label for="pwCurrent">現在のパスワード</label>
        <input type="password" id="pwCurrent" autocomplete="current-password" required>
      </div>
      <div class="form-field">
        <label for="pwNew">新しいパスワード (8文字以上)</label>
        <input type="password" id="pwNew" autocomplete="new-password" minlength="8" required>
      </div>
      <div id="pwMessage" style="font-size:0.84rem;margin-bottom:0.5rem;"></div>
      <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:1rem;">
        <button type="button" class="btn" id="btnCancelPw">キャンセル</button>
        <button type="submit" class="btn btn-primary">パスワードを更新</button>
      </div>
    </form>
  </dialog>

  <!-- 削除確認モーダル (<dialog>) -->
  <dialog id="deleteDialog" class="dialog-sm" aria-labelledby="deleteDialogTitle">
    <div class="dialog-header">
      <h2 id="deleteDialogTitle">記事の削除確認</h2>
    </div>
    <div class="dialog-body">
      <p id="deleteConfirmText" style="margin:0 0 1rem 0;">この記事を削除しますか？（元ファイルは <code>backups/</code> に退避されます）</p>
      <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
        <button type="button" class="btn" id="btnCancelDelete" autofocus>キャンセル</button>
        <button type="button" class="btn btn-danger" id="btnConfirmDelete">削除を実行</button>
      </div>
    </div>
  </dialog>

  <div class="toast-bar" id="toastBar"></div>

  <script>
    (function () {
      const API_BASE = window.location.pathname;
      let state = {
        authenticated: false,
        csrf_token: '',
        is_default_password: false,
        nextPostId: '902',
        posts: [],
      };
      let pendingDeletePostId = '';

      const el = (id) => document.getElementById(id);
      const editorDialog = el('editorDialog');
      const passwordDialog = el('passwordDialog');
      const deleteDialog = el('deleteDialog');

      // Reset dialog.returnValue on close per modern-web-guidance
      [editorDialog, passwordDialog, deleteDialog].forEach((dlg) => {
        dlg.addEventListener('close', () => {
          dlg.returnValue = '';
        });
      });

      function showToast(msg, isError) {
        const bar = el('toastBar');
        bar.textContent = msg;
        bar.style.background = isError ? '#dc2626' : '#0f172a';
        bar.style.display = 'block';
        clearTimeout(bar._timer);
        bar._timer = setTimeout(() => {
          bar.style.display = 'none';
        }, 4200);
      }

      async function callApi(endpoint, payload) {
        const opts = payload !== undefined
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...payload, csrf_token: state.csrf_token }),
            }
          : { method: 'GET', cache: 'no-store' };

        const res = await fetch(API_BASE + '?api=' + encodeURIComponent(endpoint) + '&_t=' + Date.now(), opts);
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch (e) {
          throw new Error('サーバー応答の解析に失敗しました: ' + text.slice(0, 120));
        }
      }

      function renderUI() {
        const isAuth = Boolean(state.authenticated);
        el('loginView').classList.toggle('hidden', isAuth);
        el('dashboardView').classList.toggle('hidden', !isAuth);
        el('btnRebuildAll').classList.toggle('hidden', !isAuth);
        el('btnOpenPassword').classList.toggle('hidden', !isAuth);
        el('btnLogout').classList.toggle('hidden', !isAuth);
        el('defaultPwBanner').classList.toggle('hidden', !(isAuth && state.is_default_password));

        if (!isAuth) return;

        el('statTotal').textContent = state.stats ? state.stats.total : state.posts.length;
        el('statPublished').textContent = state.stats ? state.stats.published : 0;
        el('statDraft').textContent = state.stats ? state.stats.draft : 0;

        renderTable();
      }

      function renderTable() {
        const q = (el('searchInput').value || '').trim().toLowerCase();
        const cat = el('categoryFilter').value;
        const st = el('statusFilter').value;

        const filtered = state.posts.filter((p) => {
          if (cat !== 'all' && p.category !== cat) return false;
          if (st === 'published' && p.draft) return false;
          if (st === 'draft' && !p.draft) return false;
          if (q) {
            const hay = (p.postId + ' ' + p.title + ' ' + p.description + ' ' + p.body).toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const tbody = el('postsTableBody');
        tbody.innerHTML = '';

        filtered.forEach((p) => {
          const tr = document.createElement('tr');
          const statusClass = p.draft ? 'status-pill status-draft' : 'status-pill status-published';
          const statusLabel = p.draft ? '🟠 下書き (410)' : '🟢 公開中';
          const toggleLabel = p.draft ? '公開にする' : '下書きへ';

          tr.innerHTML = `
            <td class="num-col"><strong>#${escapeHtml(p.postId)}</strong></td>
            <td><span class="${statusClass}">${statusLabel}</span></td>
            <td>
              <div style="font-weight:700;color:var(--accent);cursor:pointer;" data-edit="${escapeHtml(p.postId)}">${escapeHtml(p.title)}</div>
              <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(p.url)}</div>
            </td>
            <td><span class="cat-pill">${escapeHtml(p.categoryLabel)}</span></td>
            <td class="num-col">${escapeHtml(p.pubDate)}</td>
            <td class="num-col">${Number(p.charCount || 0).toLocaleString()} 字</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn" data-edit="${escapeHtml(p.postId)}">✏️ 編集</button>
              <button type="button" class="btn" data-toggle="${escapeHtml(p.postId)}">${toggleLabel}</button>
              ${!p.draft ? `<a href="/archives/${encodeURIComponent(p.postId)}" target="_blank" rel="noopener" class="btn">↗ 表示</a>` : ''}
            </td>
          `;
          tbody.appendChild(tr);
        });
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function updatePreview() {
        const raw = el('fBody').value || '';
        const plain = raw.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
        el('charCountLabel').textContent = plain.length.toLocaleString();

        // 簡易プレビュー描画
        let html = raw
          .replace(/\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]/g, '<div style="margin:1rem 0;padding:0.85rem 1rem;background:#d1d0cd;border-left:5px solid #3f3f3e;border-radius:4px;"><strong>📊 [自動変換カード] カテゴリ対応シミュレーター案内枠 ($1)</strong></div>')
          .replace(/^###\s+(.+)$/gm, '<h3>$1</h3>')
          .replace(/^##\s+(.+)$/gm, '<h2>$1</h2>')
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/`([^`]+)`/g, '<code>$1</code>')
          .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;border-radius:4px;">')
          .replace(/\n\n+/g, '</p><p>');
        el('previewPane').innerHTML = '<p>' + html + '</p>';
      }

      function openEditor(post) {
        const isNew = !post;
        el('editorDialogTitle').textContent = isNew
          ? '新規記事の作成 (自動採番 #' + state.nextPostId + ')'
          : '記事 #' + post.postId + ' の編集';
        el('fPostId').value = isNew ? state.nextPostId : post.postId;
        el('fPostId').readOnly = !isNew;
        el('fCategory').value = isNew ? 'dx-practice' : post.category;
        el('fPubDate').value = isNew ? new Date().toISOString().slice(0, 10) : post.pubDate;
        el('fUpdatedDate').value = isNew ? '' : (post.updatedDate || '');
        el('fStatus').value = isNew ? 'published' : (post.draft ? 'draft' : 'published');
        el('fTitle').value = isNew ? '' : post.title;
        el('fDescription').value = isNew ? '' : post.description;
        el('fHeroImage').value = isNew ? '' : (post.heroImage || '');
        el('fTags').value = isNew ? '' : (Array.isArray(post.tags) ? post.tags.join(', ') : '');
        el('fBody').value = isNew ? '' : post.body;
        el('btnDeleteInModal').classList.toggle('hidden', isNew);
        updatePreview();
        editorDialog.showModal();
      }

      async function refreshState() {
        const res = await callApi('state');
        if (res && res.ok) {
          state = res;
          renderUI();
        }
      }

      // イベント登録
      el('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        el('loginError').textContent = '';
        const res = await callApi('login', {
          user: el('loginUser').value,
          password: el('loginPass').value,
        });
        if (!res.ok) {
          el('loginError').textContent = res.error || 'ログインに失敗しました。';
          return;
        }
        el('loginPass').value = '';
        await refreshState();
        showToast('ログインしました。');
      });

      el('btnLogout').addEventListener('click', async () => {
        await callApi('logout', {});
        await refreshState();
      });

      el('searchInput').addEventListener('input', renderTable);
      el('categoryFilter').addEventListener('change', renderTable);
      el('statusFilter').addEventListener('change', renderTable);

      el('btnNewPost').addEventListener('click', () => openEditor(null));
      el('btnCloseEditor').addEventListener('click', () => editorDialog.close());
      el('btnCancelEditor').addEventListener('click', () => editorDialog.close());
      el('fBody').addEventListener('input', updatePreview);

      el('postsTableBody').addEventListener('click', async (e) => {
        const editBtn = e.target.closest('[data-edit]');
        if (editBtn) {
          const id = editBtn.getAttribute('data-edit');
          const post = state.posts.find((p) => p.postId === id);
          if (post) openEditor(post);
          return;
        }
        const toggleBtn = e.target.closest('[data-toggle]');
        if (toggleBtn) {
          const id = toggleBtn.getAttribute('data-toggle');
          const post = state.posts.find((p) => p.postId === id);
          if (!post) return;
          toggleBtn.disabled = true;
          const res = await callApi('toggle_status', { postId: id, draft: !post.draft });
          toggleBtn.disabled = false;
          if (!res.ok) {
            showToast(res.error || 'エラーが発生しました', true);
            return;
          }
          showToast(res.message);
          await refreshState();
        }
      });

      el('btnSavePost').addEventListener('click', async () => {
        const btn = el('btnSavePost');
        btn.disabled = true;
        const payload = {
          postId: el('fPostId').value,
          category: el('fCategory').value,
          pubDate: el('fPubDate').value,
          updatedDate: el('fUpdatedDate').value,
          status: el('fStatus').value,
          draft: el('fStatus').value === 'draft',
          title: el('fTitle').value,
          description: el('fDescription').value,
          heroImage: el('fHeroImage').value,
          tags: el('fTags').value,
          body: el('fBody').value,
        };
        const res = await callApi('save', payload);
        btn.disabled = false;
        if (!res.ok) {
          showToast(res.error || '保存に失敗しました', true);
          return;
        }
        editorDialog.close();
        showToast(res.message);
        await refreshState();
      });

      el('btnDeleteInModal').addEventListener('click', () => {
        pendingDeletePostId = el('fPostId').value;
        el('deleteConfirmText').textContent = `記事 #${pendingDeletePostId}「${el('fTitle').value}」を削除しますか？（元ファイルは backups/ に自動退避されます）`;
        deleteDialog.showModal();
      });

      el('btnCancelDelete').addEventListener('click', () => deleteDialog.close());
      el('btnConfirmDelete').addEventListener('click', async () => {
        if (!pendingDeletePostId) return;
        const res = await callApi('delete', { postId: pendingDeletePostId });
        deleteDialog.close();
        if (!res.ok) {
          showToast(res.error || '削除に失敗しました', true);
          return;
        }
        editorDialog.close();
        showToast(res.message);
        await refreshState();
      });

      // 画像アップロード
      el('fImageUpload').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const base64 = String(reader.result || '').split(',')[1] || '';
          const res = await callApi('upload_image', { filename: file.name, base64 });
          if (!res.ok) {
            showToast(res.error || '画像アップロード失敗', true);
            return;
          }
          el('fHeroImage').value = res.publicPath;
          const mdImg = `\n![${file.name}](${res.publicPath})\n`;
          el('fBody').value += mdImg;
          updatePreview();
          showToast('画像をアップロードしました: ' + res.publicPath);
        };
        reader.readAsDataURL(file);
      });

      // パスワード変更モーダル
      function openPwModal() {
        el('pwCurrent').value = '';
        el('pwNew').value = '';
        el('pwMessage').textContent = '';
        passwordDialog.showModal();
      }
      el('btnOpenPassword').addEventListener('click', openPwModal);
      el('btnBannerChangePw').addEventListener('click', openPwModal);
      el('btnClosePw').addEventListener('click', () => passwordDialog.close());
      el('btnCancelPw').addEventListener('click', () => passwordDialog.close());

      el('passwordForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await callApi('change_password', {
          current_password: el('pwCurrent').value,
          new_password: el('pwNew').value,
        });
        if (!res.ok) {
          el('pwMessage').style.color = 'var(--danger)';
          el('pwMessage').textContent = res.error || '変更に失敗しました';
          return;
        }
        passwordDialog.close();
        showToast(res.message);
        await refreshState();
      });

      el('btnRebuildAll').addEventListener('click', async () => {
        const res = await callApi('rebuild_all', {});
        if (!res.ok) {
          showToast(res.error || '再生成に失敗しました', true);
          return;
        }
        showToast(res.message);
        await refreshState();
      });

      refreshState();
    })();
  </script>
</body>
</html>
