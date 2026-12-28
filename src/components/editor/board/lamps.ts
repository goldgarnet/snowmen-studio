/** Colours of a button and of a colour wall: clear and light, so that the lit pieces of the border still stand out. */
export interface Lamp {
  /** The plate, and the glass or crystal of a wall. */
  face: string;
  /** The same colour in the shade: grooves without light, the side of the plate, the far side of a wall. */
  deep: string;
  /** A lit piece of the border, and the light around it. */
  on: string; glow: string;
  /** Dark lines, and the light upper edge of a wall. */
  ink: string; rim: string;
}

const lamp = (face: string, deep: string, on: string, glow: string, ink: string, rim: string): Lamp => ({ face, deep, on, glow, ink, rim });

export const LAMPS: { goal: Lamp; groups: readonly Lamp[] } = {
  goal: lamp('#5ae597', '#1f9d58', '#d9ffe8', '#12e276', '#0d5a31', '#bcf8d5'),
  // utils/buttonGroups.ts 의 색 번호 순서: 노랑 · 빨강 · 남색 · 주황 · 분홍 · 청록 · 보라 · 하양
  groups: [
    lamp('#ffd943', '#d19200', '#fff8c4', '#ffae00', '#6d4a00', '#ffeea6'),
    lamp('#ff6d7f', '#d22f4b', '#ffe2e6', '#ff1f45', '#6d1024', '#ffc0c8'),
    lamp('#6798ff', '#3159cc', '#dfeaff', '#2f6bff', '#142c6b', '#c0d4ff'),
    lamp('#ffa54e', '#d66a10', '#ffecd4', '#ff7a00', '#6f3300', '#ffd5aa'),
    lamp('#ff9ad2', '#d4529a', '#ffe6f5', '#ff3fae', '#701c4c', '#ffd2eb'),
    lamp('#3edbd6', '#0f9492', '#d6fffd', '#00d5d0', '#04494a', '#aef5f1'),
    lamp('#b48bff', '#7840d0', '#efe4ff', '#8a3dff', '#371670', '#dccaff'),
    lamp('#eef4fb', '#8c9db5', '#ffffff', '#8cc8ff', '#3f4f68', '#ffffff'),
  ],
};
