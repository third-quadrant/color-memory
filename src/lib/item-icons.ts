import type { HandId } from "./color-room.ts";

const point = (radius: number, degrees: number) => {
  const angle = degrees * Math.PI / 180;
  return `${(16 + radius * Math.cos(angle)).toFixed(2)} ${(16 + radius * Math.sin(angle)).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M${point(11, from)}A11 11 0 0 1 ${point(11, to)}`;
const circle = (x: number, radius: number) => `M${x + radius} 16A${radius} ${radius} 0 1 1 ${x - radius} 16A${radius} ${radius} 0 1 1 ${x + radius} 16`;

// Every icon is a set of single strokes, so each can be drawn on and undone line by line.
export const STROKES: Record<HandId, readonly string[]> = {
  outline: [arc(-80, 15), arc(32, 74), arc(96, 188), arc(206, 226), arc(240, 266)],
  afterimage: [circle(11, 8), circle(16, 8), circle(21, 8)],
  study: ["M6 6H26V26H6Z", "M26 6 6 26", "M26 11 11 26", "M26 16 16 26", "M26 21 21 26"],
  sample: ["M10 10H22V22H10Z", "M16 3V7", "M16 25V29", "M3 16H7", "M25 16H29"],
  blank: ["M6 12V6H12", "M20 6H26V12", "M26 20V26H20", "M12 26H6V20"],
  vanishing: ["M3 12H29", "M3 27 16 12", "M11.5 27 16 12", "M20.5 27 16 12", "M29 27 16 12"],
  overpaint: ["M24.6 8.8C24.8 5 18.6 3.2 13.8 4.6C8.8 6.1 7.6 10.6 11.6 13.2C15 15.4 20.6 16 22.2 19.6C24 23.8 18 27.6 11.8 26.8C8 26.3 5.2 24.2 4.4 21.2", "M22.4 8.6C21.6 6.4 17.6 5.8 14.6 6.9C11.4 8.1 11 10.4 13.6 12C17.2 14.2 22.8 14.8 24.8 18.8C26.6 22.6 23.6 26.6 19 28.4", "M15.2 9.2C14 9.8 14.4 10.6 15.8 11.3", "M18.6 17.8C20.6 19.8 19.8 22.4 16.4 23.8C13.6 24.9 10.4 24.7 8.2 23.2"],
  gilding: ["M20 8.8 16 4 6 16 16 28 20 23.2", "M20 8.8V23.2", "M20 8.8 13 14.5 20 23.2"],
  exposure: [circle(16, 12), ...[0, 60, 120, 180, 240, 300].map(angle => `M${point(12, angle)}L${point(5.5, angle + 72)}`)],
  aperture: [circle(16, 12), circle(16, 3.5), ...[45, 135, 225, 315].map(angle => `M${point(12, angle)}L${point(5.5, angle)}`)],
  pointillism: ["M7 9h.01", "M16 6h.01", "M25 10h.01", "M11 16h.01", "M20 15h.01", "M6 23h.01", "M15 25h.01", "M25 22h.01"],
  complement: ["M14.5 4.5A11.5 11.5 0 0 0 14.5 27.5Z", "M17.5 4.5A11.5 11.5 0 0 1 17.5 27.5Z", "M17.5 9.5H25", "M17.5 14H28.5", "M17.5 18.5H28", "M17.5 23H24.5"],
  print: ["M16 3V29", "M12.5 8V24H4Z", "M19.5 8V24H28Z"],
  croquis: ["M4 21C8 7 13 5 12 14S15 25 19 15 26 7 28 12", "M6 28H24"],
  diptych: ["M14 7V27L4 24V4Z", "M18 7V27L28 24V4Z"],
  critique: ["M4 6H28V22H15L9 28V22H4Z", "M9.5 11.5H22.5", "M9.5 16.5H17.5"],
  signature: ["M6 6H26V26H6Z", "M11.5 11V21", "M11.5 16H16.5", "M21 11V21", "M16.5 11V21"],
  varnish: ["M16 4C21 11 25 15 25 20A9 9 0 0 1 7 20C7 15 11 11 16 4Z", "M11.5 20A4.5 4.5 0 0 0 16 24.5"],
  fresco: ["M5 5H27V27H5Z", "M12 5 16 12 10 18 15 27", "M16 12 21 15 27 13", "M10 18 5 17"],
};
