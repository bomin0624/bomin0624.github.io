import { getCollection } from 'astro:content';
import { PAGES } from '../config';

async function getActiveEntries() {
    return [
        ...(PAGES.publications.isActive !== false ? await getCollection('publications') : []),
        ...(PAGES.talks.isActive !== false ? await getCollection('talks') : []),
        ...(PAGES.projects.isActive !== false ? await getCollection('projects') : []),
        ...(PAGES.blog.isActive !== false ? await getCollection('posts') : []),
        ...(PAGES.teaching.isActive !== false ? await getCollection('teaching') : []),
    ];
}

export async function getAllTags() {
    const allEntries = await getActiveEntries();
    const tags: Record<string, number> = {};

    allEntries.forEach(entry => {
        const entryTags = entry.data.tags || [];
        entryTags.forEach((tag: string) => {
            const normalizedTag = tag.trim().toLowerCase();
            if (normalizedTag) {
                tags[normalizedTag] = (tags[normalizedTag] || 0) + 1;
            }
        });
    });

    return Object.entries(tags)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export async function getContentByTag(tag: string) {
    const normalizedSearchTag = tag.toLowerCase();

    const entries = await getActiveEntries();
    return entries.filter(entry =>
        entry.data.tags?.some(t => t.trim().toLowerCase() === normalizedSearchTag)
    ).sort((a, b) => {
        const dateA = new Date((a.data as any).date || 0);
        const dateB = new Date((b.data as any).date || 0);
        return dateB.getTime() - dateA.getTime();
    });
}
