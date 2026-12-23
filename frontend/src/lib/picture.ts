export function smallPicture(url: string): string {
  return url.includes('wikimedia.org/') ? url.replace(/\/\d+px-/, '/500px-') : url;
}
