const paths = {
  jump: '<path d="M4 13 12 4l8 9h-5v7H9v-7Z" fill="currentColor"/>',
  dive: '<path d="M3 14h6m-4 4h8M2 10h4m4 0 4 4 8-6-4-4Z"/><circle cx="20" cy="16" r="2" fill="currentColor"/>',
  grab: '<path d="M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7c-4 0-6-3-10-9-1-2 1-4 3-2l2 2Z"/>',
  move: '<path d="M2 12h20M12 2v20M9 5l3-3 3 3m4 4 3 3-3 3m-4 4-3 3-3-3M5 15l-3-3 3-3"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  crown: '<path d="m2 6 5 4 5-7 5 7 5-4-3 12H5Zm4 15h12" fill="currentColor"/>',
  star: '<path fill="currentColor" d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/>',
  edit: '<path d="m3 21 5-1L21 7l-4-4L4 16Zm11-15 4 4"/>',
  wave: '<path d="M6 3 4 1m-1 6L1 6m18-2 2-2m0 6 2-1M8 14 5 9a1.5 1.5 0 0 1 2.6-1.5l3 4-3-6a1.5 1.5 0 0 1 2.7-1.4l3 6-2-5a1.5 1.5 0 0 1 2.8-1l3.9 9 .6-3c.4-2 3-1.6 3 .5L21 16c-1 7-10 8-14 3l-4-6a1.5 1.5 0 0 1 2.6-1.5Z"/>',
  dance: '<path d="M8 18V5l13-3v13M8 9l13-3"/><ellipse cx="5" cy="18" rx="3" ry="2.5" fill="currentColor"/><ellipse cx="18" cy="15" rx="3" ry="2.5" fill="currentColor"/>',
  laugh: '<circle cx="12" cy="12" r="10"/><path d="m6 10 2-2 2 2m4 0 2-2 2 2M7 14h10q-5 8-10 0Z"/>',
  cry: '<circle cx="12" cy="12" r="10"/><path d="m6 9 3 1m6 0 3-1M9 17q3-4 6 0M7 13v2m10-2v2"/>',
};
export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" fill="none">${paths[name]}</svg>`;
}
