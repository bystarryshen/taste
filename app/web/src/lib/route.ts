import { useEffect, useState } from 'react';

// Hash routes (#/test), so deep links work on GitHub Pages without server rewrites.
export function currentPath(): string {
  const h = location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h.split('?')[0] : '/';
}

export function useRoute(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const on = () => setPath(currentPath());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return path;
}

export function go(path: string) {
  if (currentPath() === path) return;
  location.hash = `#${path}`;
  window.scrollTo(0, 0);
}
