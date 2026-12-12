export function isSpectatorLocation(url) {
  return new URL(url).searchParams.get('view') === 'spectator';
}

export function spectatorUrl(url) {
  const link = new URL(url);
  link.pathname = '/';
  link.search = '?view=spectator';
  link.hash = '';
  link.username = '';
  link.password = '';
  return link.href;
}
