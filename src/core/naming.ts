// Procedural member names and flavor lines. All original.

import { nextRand } from "./rng";

const FIRST = [
  "Bram","Elsa","Tam","Wren","Oska","Mirel","Dovan","Petra","Hale","Ysolt",
  "Corin","Maeva","Jorun","Liss","Edrick","Nyra","Fenwick","Oriel","Sable","Tova",
  "Garrick","Imke","Rolf","Senna","Aldous","Vesta","Pim","Lorca","Hesper","Quill",
];
const LAST = [
  "Mosswick","Emberlane","Thornquist","Duskwell","Fernsby","Lanternby","Ashdown",
  "Greywick","Pinehollow","Marrowgate","Foxfell","Bramblefen","Coldbrook","Owlsworth",
  "Tallowmere","Ravenstead","Mistveil","Hollowood","Stonebridge","Gloamfield",
];

export function randomName(state: { rngState: number }): string {
  const f = FIRST[Math.floor(nextRand(state) * FIRST.length)];
  const l = LAST[Math.floor(nextRand(state) * LAST.length)];
  return `${f} ${l}`;
}

export const EXPEDITION_STORIES = {
  poor: [
    "The fog turned them back early.",
    "A rotted bridge cost them half their packs.",
    "Whispers in the dark scattered the party.",
  ],
  fair: [
    "A steady march, there and back by lantern light.",
    "Nothing glorious — but the packs came home full enough.",
    "They kept to the old waymarks and it paid.",
  ],
  good: [
    "They found an untouched cache beneath the roots.",
    "A friendly tinker shared maps and a shortcut.",
    "The Gloam thinned, and they worked fast.",
  ],
  great: [
    "Songs will be sung in the tavern tonight.",
    "They walked out of the dusk shining with finds.",
    "A sealed vault opened to their lantern's light.",
  ],
} as const;

export const MILESTONE_FLAVOR: Record<string, string> = {
  ironroot: "The road to the Ironroot Hills is open.",
  whisperwood: "The Whisperwood murmurs a welcome.",
  moonfen: "Moonlight pools in the drowned ruins — and rivals stir.",
  ashenspire: "The dead beacon waits at the top of the world.",
  gloamwild: "Beyond the last lantern, the Gloamwild breathes.",
};
