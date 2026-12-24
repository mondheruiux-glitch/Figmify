/** Runs in the page: the visible text, normalized and lowercased (at most 4000 characters), and the first heading. */
export function readPageText(): { text: string; h1: string } {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const root = document.body as HTMLElement | null;
  return {
    text: norm(root?.innerText ?? '').slice(0, 4000),
    h1: norm((document.querySelector('h1') as HTMLElement | null)?.innerText ?? '').slice(0, 80),
  };
}
