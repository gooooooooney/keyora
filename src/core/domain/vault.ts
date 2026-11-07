export type VaultRecord = Readonly<{
  id: string;
  name: string;
  username: string;
  website: string;
  password: string;
}>;

export type VaultSession =
  | { readonly kind: "locked" }
  | { readonly kind: "unlocked"; readonly records: readonly VaultRecord[] };
