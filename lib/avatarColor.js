// Deterministically picks an avatar color for a player from the theme's palette, so each name gets a stable color identity.
export function avatarColorFor(name, palette) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length];
}
