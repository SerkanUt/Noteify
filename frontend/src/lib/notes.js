const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

export const defaultName = (midi) => `${SHARP_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
