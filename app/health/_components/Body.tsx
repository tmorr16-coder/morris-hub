'use client';

// The body drawing: an average adult, about seven and a half heads tall. Each
// shape is one half around x = 0 and is mirrored. An illustration for choosing
// muscles, not a medical reference.

import * as React from 'react';

export type MuscleGroup =
  | 'chest' | 'back' | 'lats' | 'shoulders' | 'traps'
  | 'biceps' | 'triceps' | 'forearms'
  | 'abs' | 'obliques'
  | 'quads' | 'hamstrings' | 'glutes' | 'calves';

export const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: 'Chest', back: 'Lower back', lats: 'Lats', shoulders: 'Shoulders',
  biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms',
  abs: 'Abs', obliques: 'Obliques', traps: 'Traps',
  quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves',
};

type Shape = [MuscleGroup, string];
const BODY = ((): { skin: string; head: string; ear: string; front: Shape[]; back: Shape[]; fl: string; bl: string } => {
  const skin = 'M0 104 L24 108 C25 128 26 138 31 147 C46 158 70 161 88 167 C108 174 118 194 119 216 C121 240 126 262 130 285 C133 305 137 322 141 340 C148 365 154 395 157 425 C158 437 160 447 163 457 C172 469 177 488 175 506 C174 520 169 531 163 531 C160 537 154 535 152 528 C147 527 145 519 146 509 C142 498 141 480 143 462 C137 440 125 405 118 375 C113 358 111 345 108 330 C102 305 95 275 91 247 C90 240 89 236 87 233 C86 256 83 285 79 310 C76 332 76 345 80 362 C86 385 92 405 94 432 C98 470 98 510 93 550 C89 585 82 615 78 645 C76 665 78 680 81 700 C86 730 82 765 72 800 C67 820 64 835 64 848 C68 858 80 868 86 878 C88 886 80 890 67 889 C52 890 42 888 38 880 C36 868 38 852 37 840 C34 805 27 770 25 735 C24 710 27 690 28 668 C28 645 25 622 20 590 C14 545 8 505 4 466 L0 460 Z';
  const head = 'M0 8 C29 8 45 30 44 62 C43 74 42 80 40 87 C36 106 20 126 0 127 Z', ear = 'M43 60 C50 56 52 66 49 75 C47 82 43 85 41 82 Z';
  const delt = 'M88 171 C107 177 117 196 117 216 C118 232 120 244 121 254 C112 246 103 232 97 217 C92 203 86 189 77 179 C80 173 84 171 88 171 Z', arm = 'M97 224 C104 238 113 250 122 260 C127 280 131 302 135 322 C129 331 120 331 113 325 C106 300 99 270 95 246 C94 236 95 229 97 224 Z', fore = 'M113 332 C121 338 131 337 138 330 C146 352 152 388 155 424 C155 435 153 444 149 451 C144 448 141 440 139 432 C133 405 123 385 118 368 C115 355 113 343 113 332 Z';
  return {
    skin, head, ear,
    front: [['traps', 'M27 139 C30 149 42 156 62 162 C48 166 34 167 20 165 C24 157 26 148 27 139 Z'], ['shoulders', delt], ['chest', 'M4 178 C26 171 54 171 74 180 C84 191 92 206 94 220 C89 237 77 248 58 251 C36 254 14 250 4 241 Z'], ['biceps', arm], ['forearms', fore],
      ['abs', 'M3 256 C16 257 28 258 35 262 C39 290 39 325 37 355 C34 390 24 418 10 437 C7 439 5 439 3 438 Z'], ['obliques', 'M40 262 C54 260 70 255 81 246 C81 270 79 292 76 312 C73 330 73 346 76 361 C80 375 84 387 86 399 C70 397 53 393 39 385 C42 365 43 345 43 325 C43 302 42 280 40 262 Z'],
      ['quads', 'M89 432 C94 470 94 510 89 550 C85 580 79 606 74 628 C68 635 61 633 57 625 C50 633 40 637 33 630 C30 600 25 570 20 540 C16 512 16 490 22 476 C36 456 60 438 89 432 Z'], ['calves', 'M75 690 C81 705 83 725 79 750 C76 772 71 790 66 806 C61 790 59 765 61 735 C62 715 67 700 75 690 Z'], ['calves', 'M32 690 C29 710 28 730 31 752 C34 772 38 790 42 804 C45 785 45 755 42 730 C40 712 37 700 32 690 Z']],
    back: [['traps', 'M3 122 C14 123 21 130 28 147 C44 157 66 162 80 168 C66 178 52 184 44 196 C34 222 20 262 3 292 Z'], ['shoulders', 'M85 172 C104 176 117 196 117 216 C118 230 119 240 120 250 C108 241 95 227 81 214 C67 204 57 199 52 194 C60 184 72 176 85 172 Z'], ['lats', 'M50 202 C64 211 82 224 90 237 C88 262 83 288 78 314 C75 326 74 336 74 344 C57 340 38 330 22 310 C16 300 14 294 12 287 C26 262 40 232 50 202 Z'], ['back', 'M3 300 C7 300 10 300 13 304 C22 322 40 338 65 349 C61 365 50 380 35 387 C22 391 10 395 3 398 Z'], ['triceps', arm], ['forearms', fore],
      ['glutes', 'M3 405 C18 395 44 387 67 385 C83 393 91 413 92 434 C93 456 85 474 67 482 C44 490 20 486 5 468 Z'], ['hamstrings', 'M90 478 C93 510 90 545 84 576 C80 602 75 624 72 642 C67 650 59 650 55 640 C52 632 48 632 45 640 C42 648 36 648 33 640 C30 606 24 575 18 545 C13 520 11 500 11 488 C30 499 66 496 90 478 Z'], ['calves', 'M75 672 C84 692 87 720 82 748 C79 764 73 777 65 780 C61 772 57 768 53 770 C49 780 42 784 37 776 C30 752 27 728 28 704 C29 690 32 680 35 670 C46 664 65 664 75 672 Z']],
    // Soft surface lines: collarbone, ribs, knee, spine and so on
    fl: 'M10 170 C30 163 55 163 80 170 M4 288 C15 291 27 291 37 287 M4 322 C15 325 28 325 38 321 M4 356 C14 359 27 359 36 355 M56 470 C62 520 62 580 57 622 M40 645 C38 660 42 674 52 676 C64 675 69 660 65 645 M150 500 L149 524 M157 502 L157 530 M165 500 L164 528',
    bl: 'M4 300 L4 396 M62 206 C58 226 50 246 40 262 M50 500 C52 550 52 600 50 632 M53 690 C54 720 54 745 53 768 M50 795 C49 815 49 835 50 852 M36 652 C46 657 62 657 74 652 M150 500 L149 524 M157 502 L157 530 M165 500 L164 528'
  };
})();

export const MUSCLE_COLORS = { work: '#14833F', recent: '#EDB02F', avoid: '#B3261E' };
export type MuscleState = keyof typeof MUSCLE_COLORS;

const HAIR = {
  front: 'M0 6 C32 5 49 28 46 60 C42 56 41 46 37 39 C26 33 12 32 0 32 Z',
  back: 'M0 6 C32 5 49 28 46 62 C44 82 38 96 28 104 C18 108 8 109 0 109 Z',
};
const EDGE = [BODY.skin.replace('M0 104 L24 108', 'M24 112').replace(' L0 460 Z', ''), BODY.head.replace(' Z', '')];

const Both = ({ children }: { children: React.ReactNode }) => <>{children}<g transform="scale(-1 1)">{children}</g></>;

/** One side of the body. The chips beside it do the same job for a keyboard or screen reader. */
export function Body({ view = 'front', size = 138, state = {}, onMuscleClick }: {
  view?: 'front' | 'back'; size?: number; state?: Partial<Record<MuscleGroup, MuscleState>>; onMuscleClick?: (group: MuscleGroup) => void;
}) {
  const id = React.useId();
  const on = Object.entries(state).filter(([, v]) => v === 'work').map(([g]) => MUSCLE_LABELS[g as MuscleGroup]);
  return (
    <figure>
      <svg viewBox="-182 0 364 898" width={size} height={Math.round(size * 2.467)} role="img" aria-label={`${view === 'front' ? 'Front' : 'Back'} of the body${on.length ? `, working ${on.join(', ')}` : ''}`}>
        <defs>
          <clipPath id={`${id}c`}><path d={BODY.skin} /><path d={BODY.head} /><path transform="scale(-1 1)" d={BODY.skin} /><path transform="scale(-1 1)" d={BODY.head} /></clipPath>
          <filter id={`${id}f`} x="-20%" y="-10%" width="140%" height="120%"><feGaussianBlur stdDeviation="8" /></filter>
        </defs>
        <Both><path d={BODY.ear} fill="#A97455" /><path d={BODY.skin} fill="#C8957A" /><path d={BODY.head} fill="#C8957A" /></Both>
        <Both>
          {BODY[view].map(([g, d], i) => {
            const c = state[g] && MUSCLE_COLORS[state[g]];
            return <path key={i} data-muscle={g} d={d} fill={c || '#BD866A'} stroke={c ? '#FFF3EA' : '#A97357'} strokeWidth={c ? 2.5 : 1.3}
              onClick={onMuscleClick ? () => onMuscleClick(g) : undefined} style={onMuscleClick ? { cursor: 'pointer' } : undefined} />;
          })}
        </Both>
        <g pointerEvents="none">
          <g clipPath={`url(#${id}c)`}>
            <Both><path d={view === 'front' ? BODY.fl : BODY.bl} fill="none" stroke="#6F412B" strokeOpacity=".3" strokeWidth="1.8" strokeLinecap="round" /></Both>
            <g filter={`url(#${id}f)`} fill="none" stroke="#5A2F1C" strokeOpacity=".5" strokeWidth="15"><Both>{EDGE.map((d) => <path key={d} d={d} />)}</Both></g>
          </g>
          <Both><path d={HAIR[view]} fill="#2E211B" /></Both>
        </g>
      </svg>
      <figcaption>{view === 'front' ? 'Front' : 'Back'}</figcaption>
    </figure>
  );
}

export const BodyPair = (p: Omit<React.ComponentProps<typeof Body>, 'view'>) => <div className="figs"><Body {...p} view="front" /><Body {...p} view="back" /></div>;

export default Body;
