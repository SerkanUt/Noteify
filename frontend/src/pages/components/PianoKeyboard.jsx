import { memo } from "react";
import { defaultName } from "../../lib/notes";

const LOWEST = 21;
const HIGHEST = 108;
const WHITE_PCS = new Set([0, 2, 4, 5, 7, 9, 11]);

const WW = 10;
const WH = 46;
const BW = 6;
const BH = 29;
const TOP = 14;
const BOTTOM = 10;

const whites = [];
const blacks = [];
for (let midi = LOWEST, w = 0; midi <= HIGHEST; midi++) {
  if (WHITE_PCS.has(midi % 12)) {
    whites.push({ midi, x: w * WW });
    w++;
  } else {
    blacks.push({ midi, x: w * WW - BW / 2 });
  }
}
const WIDTH = whites.length * WW;
const HEIGHT = TOP + WH + BOTTOM;
const keyX = new Map([...whites.map((k) => [k.midi, k.x + WW / 2]), ...blacks.map((k) => [k.midi, k.x + BW / 2])]);

function keyClass(midi, active, selected) {
  if (selected.has(midi)) return "key is-selected";
  if (active.has(midi)) return "key is-active";
  return "key";
}

function PianoKeyboard({ active, selected }) {
  return (
    <svg className="piano" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="88-key piano">
      <g transform={`translate(0 ${TOP})`}>
        {whites.map(({ midi, x }) => (
          <rect key={midi} className={`${keyClass(midi, active, selected)} key--white`} x={x} y={0} width={WW} height={WH} rx={1.2}>
            <title>{defaultName(midi)}</title>
          </rect>
        ))}
        {blacks.map(({ midi, x }) => (
          <rect key={midi} className={`${keyClass(midi, active, selected)} key--black`} x={x} y={0} width={BW} height={BH} rx={0.8}>
            <title>{defaultName(midi)}</title>
          </rect>
        ))}
        {whites
          .filter(({ midi }) => midi % 12 === 0)
          .map(({ midi, x }) => (
            <text key={midi} className="piano__c" x={x + WW / 2} y={WH + 7.5}>
              C{midi / 12 - 1}
            </text>
          ))}
      </g>
      {[...selected].map(([midi, name]) =>
        keyX.has(midi) ? (
          <text key={midi} className="piano__name" x={keyX.get(midi)} y={TOP - 4}>
            {name}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export default memo(PianoKeyboard);
