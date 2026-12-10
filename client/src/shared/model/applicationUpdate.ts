/** UI contract shared by the app shell and the editor's recovery controls. */
export interface ApplicationUpdate {
  available: boolean;
  dismissed: boolean;
  setDismissed(value: boolean): void;
  updating: boolean;
  error: string | null;
  update(): Promise<void>;
}
