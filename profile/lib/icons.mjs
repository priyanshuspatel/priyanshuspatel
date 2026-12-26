import * as simpleIcons from 'simple-icons';

// Simple line/geometric fallback icons (24x24 viewBox) for tools not in simple-icons
const FALLBACK_ICONS = {
  sql: '<path d="M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3zm0 6c0 1.66 3.58 3 8 3s8-1.34 8-3M4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  aws: '<path d="M6.5 16.5h11a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.2 8.2 4 4 0 0 0 6.5 16.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  strands: '<path d="M6 7h4v4H6zm8 0h4v4h-4zM6 15h4v4H6zm8 0h4v4h-4zM10 9h4M8 11v4M16 11v4M10 17h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  hardhat: '<path d="M4 16h16v2H4zm2-2a6 6 0 0 1 12 0M12 6v4M8.5 7.5l1 2.5M15.5 7.5l-1 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  portfolio: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 9h18M7 14h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 11v6M8 7.5v.5M12 17v-6m0 2a2.5 2.5 0 0 1 5 0v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  default: '<rect x="5" y="5" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/>',
};

function toSimpleIconKey(slug) {
  const clean = slug.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `si${clean.charAt(0).toUpperCase()}${clean.slice(1)}`;
}

export function renderIconSvg(slug, { x, y, size, color }) {
  const key = toSimpleIconKey(slug);
  const icon = simpleIcons[key];

  if (icon?.path) {
    const scale = (size / 24).toFixed(4);
    return `<g transform="translate(${x}, ${y}) scale(${scale})"><path d="${icon.path}" fill="${color}"/></g>`;
  }

  const fallback = FALLBACK_ICONS[slug.toLowerCase()] ?? FALLBACK_ICONS.default;
  const scale = (size / 24).toFixed(4);
  return `<g transform="translate(${x}, ${y}) scale(${scale})" color="${color}">${fallback}</g>`;
}
