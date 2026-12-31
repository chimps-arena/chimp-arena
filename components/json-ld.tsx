/**
 * Structured data for search engines (schema.org, as JSON-LD). A plain
 * script tag, as the Next.js guide recommends: this is data, not code to
 * run. "<" is escaped so no text inside can close the tag.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
