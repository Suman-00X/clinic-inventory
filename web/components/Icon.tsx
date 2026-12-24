const PATHS = {
  home: 'M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8M7.5 5.5l9 5',
  list: 'M4 7h13M14 3l4 4-4 4M20 17H7M10 13l-4 4 4 4',
  bill: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  bell: 'M6 9a6 6 0 0112 0c0 6 3 7 3 8H3c0-1 3-2 3-8M10 21h4',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-7 8-7s7 2 8 7',
  plus: 'M12 5v14M5 12h14',
  out: 'M12 15V3M8 7l4-4 4 4M4 13v7h16v-7',
  up: 'M4 17l6-6 4 4 6-8M15 7h5v5',
  down: 'M4 7l6 6 4-4 6 8M15 17h5v-5',
  undo: 'M4 9h10a6 6 0 010 12H9M8 5L4 9l4 4',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5',
  x: 'M6 6l12 12M18 6L6 18',
  back: 'M20 12H4M10 6l-6 6 6 6',
  pill: 'M10.500 20.500l10-10a4.950 4.950 0 10-7-7l-10 10a4.950 4.950 0 107 7zM8.500 8.500l7 7',
  flask: 'M9 3h6M10 3v6l-5.500 9a2 2 0 001.700 3h11.600a2 2 0 001.700-3L14 9V3M7.500 15h9',
  page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  chevron: 'M6 9l6 6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
  tool: 'M14 6a4 4 0 015-3l-2.5 2.500 2 2L21 5a4 4 0 01-6 5L7 18.500a2 2 0 01-3-3L12 8a4 4 0 012-2z',
} as const;
export type IconName = keyof typeof PATHS;
export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
