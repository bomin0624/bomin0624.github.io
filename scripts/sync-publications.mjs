import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const authorId = "3nqb5NcAAAAJ";
const directory = fileURLToPath(new URL("../src/content/publications/", import.meta.url));
const pageSize = 100;

async function fetchArticles(apiKey) {
    const articles = [];
    const seen = new Set();
    for (let start = 0; ; start += pageSize) {
        const params = new URLSearchParams({
            engine: "google_scholar_author",
            author_id: authorId,
            api_key: apiKey,
            hl: "en",
            num: String(pageSize),
            start: String(start),
        });
        const response = await fetch(`https://serpapi.com/search.json?${params}`, {
            signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`SerpApi returned HTTP ${response.status}.`);
        const data = await response.json();
        if (data.error || !Array.isArray(data.articles) || !data.articles.length) {
            throw new Error("SerpApi did not return a publication list.");
        }
        const previousCount = seen.size;
        for (const article of data.articles) {
            seen.add(article.citation_id);
            articles.push(article);
        }
        if (seen.size === previousCount) throw new Error("Repeated Scholar page.");
        if (!data.serpapi_pagination?.next && data.articles.length < pageSize) return articles;
    }
}

function normalizeTitle(title) {
    return title.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]/gu, "");
}

async function existingPublications() {
    const titles = new Set();
    const ids = new Set();
    const files = await readdir(directory, { recursive: true });
    for (const file of files.filter((name) => name.endsWith(".md"))) {
        const markdown = await readFile(join(directory, file), "utf8");
        const frontmatter = markdown.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
        if (!frontmatter) throw new Error(`Missing frontmatter in ${file}.`);
        const publication = yaml.load(frontmatter[1]);
        titles.add(normalizeTitle(publication.title));
        if (publication.scholar_id) ids.add(publication.scholar_id);
    }
    return { titles, ids };
}

function categoryFor(venue) {
    if (/\b(?:arxiv|pre[-\s]?print)\b/i.test(venue)) {
        return "Preprints";
    }
    if (/言語処理学会|言語処理若手シンポジウム|\bYANS\s*\d{4}\b/i.test(venue)) {
        return "Domestic Conferences";
    }
    if (/\b(?:EACL|NAACL|EMNLP|COLING|ICAART)\b|\bInternational Conference\b/i.test(venue)) {
        return "International Conferences";
    }
    return "Other Publications";
}

async function sync() {
    const apiKey = process.env.SERPAPI_API_KEY?.trim();
    if (!apiKey) throw new Error("Set the SERPAPI_API_KEY repository secret first.");
    const { titles, ids } = await existingPublications();
    const articles = await fetchArticles(apiKey);
    // Keep the Scholar title for matching even when the local title was edited.
    for (const article of articles) {
        if (ids.has(article.citation_id)) titles.add(normalizeTitle(article.title));
    }
    const additions = [];
    for (const article of articles) {
        const title = article.title?.trim();
        const id = article.citation_id;
        const prefix = `${authorId}:`;
        if (!title || !id?.startsWith(prefix) || !/^[\w-]+$/.test(id.slice(prefix.length))) {
            throw new Error("Invalid Scholar title or citation ID.");
        }
        const normalized = normalizeTitle(title);
        if (ids.has(id) || titles.has(normalized)) continue;
        const year = String(article.year ?? "");
        const venue = article.publication?.trim().replace(/,\s*\d{4}$/, "") ?? "";
        const citation = new URL("https://scholar.google.com/citations");
        citation.search = new URLSearchParams({
            user: authorId,
            view_op: "view_citation",
            citation_for_view: id,
        });
        const data = {
            title,
            author: article.authors?.trim() || undefined,
            date: /^\d{4}$/.test(year) ? year : undefined,
            journal: venue || undefined,
            external_url: citation.href,
            category: categoryFor(venue),
            scholar_id: id,
        };
        const frontmatter = yaml.dump(data, { forceQuotes: true, lineWidth: -1 });
        additions.push({
            file: `scholar-${id.slice(prefix.length)}.md`,
            markdown: `---\n${frontmatter}---\n`,
        });
        titles.add(normalized);
        ids.add(id);
    }
    for (const { file, markdown } of additions) {
        await writeFile(join(directory, file), markdown, { flag: "wx" });
    }
    console.log(`Checked ${articles.length} Scholar articles. Added ${additions.length} publications.`);
}

await sync();
