import { resolveMediaUrl } from '../services/api';

export function buildRestroomFallbackSvg(name = 'Partner Washroom') {
  const safeName = String(name)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, 34);

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
      <rect width="640" height="360" fill="#f1f5f9"/>
      <rect x="32" y="32" width="576" height="296" rx="18" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
      <rect x="64" y="64" width="144" height="30" rx="6" fill="#ecfdf5" stroke="#a7f3d0" stroke-width="1"/>
      <text x="136" y="84" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="700" fill="#0f766e">VERIFIED WASHROOM</text>
      <g transform="translate(64, 122)">
        <rect x="0" y="0" width="96" height="96" rx="16" fill="#ecfdf5" stroke="#0f766e" stroke-width="2"/>
        <text x="48" y="58" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="28" font-weight="800" fill="#0f766e">WC</text>
      </g>
      <text x="184" y="160" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="800" fill="#0f172a">${safeName}</text>
      <text x="184" y="192" font-family="Inter, Arial, sans-serif" font-size="15" font-weight="500" fill="#475569">No custom photo uploaded yet</text>
      <rect x="184" y="214" width="108" height="26" rx="6" fill="#f8fafc" stroke="#e2e8f0"/>
      <text x="238" y="232" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="600" fill="#475569">Hygiene Checked</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getWashroomPreviewSrc(rawImage, name) {
  const resolved = resolveMediaUrl(rawImage);
  if (resolved && (resolved.startsWith('http') || resolved.startsWith('/static/uploads/') || resolved.startsWith('data:'))) {
    return resolved;
  }
  return buildRestroomFallbackSvg(name);
}
