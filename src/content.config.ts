import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

export const CATEGORIES = {
  'dx-practice': '現場DX実践記',
  'tech-infra': 'テクニカル・AI基盤',
  'business-governance': '経営・ガバナンス',
} as const;

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    postId: z.string(), // 旧WordPressの投稿ID（例: "270"）
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.enum(['dx-practice', 'tech-infra', 'business-governance']),
    heroImage: z.string().optional(), // 例: "/wp-content/uploads/2026/10/eyecatch.jpg"
    tags: z.array(z.string()).optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };