export function diaryDirectory(page = location.href) {
  const directory = new URL('./', page);
  return directory.pathname.endsWith('/next/') ? directory : new URL('next/', directory);
}
