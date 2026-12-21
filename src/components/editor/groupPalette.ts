// Colors of the AND/OR button groups, by the color index in utils/buttonGroups.ts.
// Colors avoid the goal's green, the cold floor's light blue and the wall's gray.
export interface GroupPalette {
  wall: { fill: string; line: string; edge: string; open: string };
  button: { dash: string; body: string; edge: string; core: string; text: string };
  ring: string;   // thin frame of a button's cell
  badge: { line: string; text: string; on: string; onText: string };
}

function palette(fill: string, line: string, edge: string, body: string, core: string, text: string, onText = '#fff'): GroupPalette {
  return {
    wall: { fill, line, edge, open: `${fill}1a` },
    button: { dash: line, body, edge, core, text },
    ring: `${fill}8c`,
    badge: { line: edge, text, on: fill, onText },
  };
}

export const GROUP_PALETTES: readonly GroupPalette[] = [
  {
    wall: { fill: '#e6b422', line: '#c99320', edge: '#b5860f', open: 'rgba(230,180,34,0.10)' },
    button: { dash: '#c99a1e', body: '#f2c53a', edge: '#bd9018', core: '#ffe89a', text: '#6b4a06' },
    ring: 'rgba(242, 197, 58, 0.55)',
    badge: { line: '#bd9018', text: '#7a5507', on: '#d9a520', onText: '#fff' },
  },
  {
    wall: { fill: '#c44a5e', line: '#9a3348', edge: '#7e2639', open: 'rgba(204,77,97,0.10)' },
    button: { dash: '#b8372d', body: '#cc4d61', edge: '#942e42', core: '#ffb4aa', text: '#6e1510' },
    ring: 'rgba(222, 75, 63, 0.5)',
    badge: { line: '#942e42', text: '#8a1c14', on: '#c93a2f', onText: '#fff' },
  },
  palette('#3d5a9e', '#2f4780', '#243763', '#4f6fb8', '#c3d1f0', '#1d2c50'),
  palette('#e07a2c', '#b95f1c', '#944a12', '#ee8f45', '#ffd3b0', '#6b330a'),
  palette('#dd6fae', '#b9508c', '#93396d', '#ea8bc0', '#ffd8ec', '#6d2350'),
  palette('#1f9a9a', '#167878', '#0f5c5c', '#36b3b3', '#b8ecec', '#0a4545'),
  palette('#8a5cc7', '#6c43a5', '#523182', '#a078d8', '#dfccf7', '#3b2063'),
  palette('#f3f6fa', '#9aa8b8', '#5f6e80', '#ffffff', '#e3e9f0', '#364354', '#364354'),
];
