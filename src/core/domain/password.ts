export const characterSets = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{}?",
};
export type CharacterCategory = keyof typeof characterSets;

function randomIndex(limit: number): number {
  const bytes = new Uint32Array(1);
  const ceiling = Math.floor(2 ** 32 / limit) * limit;
  do {
    crypto.getRandomValues(bytes);
  } while (bytes[0] >= ceiling);
  return bytes[0] % limit;
}

export function generatePassword(
  length: number,
  categories: CharacterCategory[],
): string {
  if (
    !Number.isInteger(length) ||
    length < 8 ||
    length > 64 ||
    categories.length === 0
  ) {
    throw new Error("请选择至少一类字符，长度须为 8 至 64。");
  }
  const sets = [...new Set(categories)].map(
    (category) => characterSets[category],
  );
  const alphabet = sets.join("");
  const characters = sets.map((set) => set[randomIndex(set.length)]);
  while (characters.length < length)
    characters.push(alphabet[randomIndex(alphabet.length)]);
  for (let index = characters.length - 1; index > 0; index--) {
    const target = randomIndex(index + 1);
    [characters[index], characters[target]] = [
      characters[target],
      characters[index],
    ];
  }
  return characters.join("");
}
