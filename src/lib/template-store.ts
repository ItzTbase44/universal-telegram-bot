// Applied-template history.
//
// Templates themselves ship in code so they cannot drift from what the build can apply.
// This store records which template was activated on which community, which is what makes
// the history real rather than reconstructed.

export interface TemplateActivation {
  key: string;
  chatId: number;
  chatType: string;
  actorId: number;
  version: number;
  settings: number;
  at: string;
}

export interface TemplateStore {
  record: (row: TemplateActivation) => Promise<boolean>;
  recent: (chatId: number, limit?: number) => Promise<TemplateActivation[]>;
}
