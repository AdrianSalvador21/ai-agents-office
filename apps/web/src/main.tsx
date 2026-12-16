// Entry: the v2 app at "/", the 3D office (the previous panel) at "/?oficina". Each one is its own chunk, so the
// office's three.js never loads in v2 and v2's styles never touch the office.
const params = new URLSearchParams(location.search);
if (params.has('oficina')) import('./legacy.tsx');
else import('./v2/main.tsx');
