// Shared domain types for the web UI.
export interface User { id: number; username: string; role: 'admin' | 'editor' | 'viewer'; is_admin?: boolean; }
export interface Label { id: number; name: string; color: string; is_inbox: boolean; is_person: boolean; document_count: number; match?: string; algo?: string; }
export interface Folder { id: number; name: string; parent_id: number | null; path: string; document_count: number; preview?: number[]; }
export interface Doc {
  id: number; title: string; created: string; added: string; modified?: string;
  original_name: string; mime: string; size: number; pages: number; sha256: string;
  has_archive: boolean; has_thumb: boolean; content?: string; summary?: string | null;
  tags: number[]; correspondent_id: number | null; doctype_id: number | null;
  folder_id: number | null; amount?: number | null; asn?: number | null;
  expires?: string | null; deleted_at?: string | null; owner_id?: number; is_private?: boolean;
  custom?: Record<string, unknown>; suggest?: Record<string, unknown>; snippet?: string;
}
export interface Route { view: string; q: string; tags: number[]; c: number | null; t: number | null; f: number | null; from: string; to: string; doc: number | null; sort: string; }
export interface Toast { id: number; text: string; kind: 'ok' | 'bad' | 'warn'; action?: { label: string; fn: () => unknown } | null; }
export interface DialogConfig { title: string; text?: string; input?: boolean; value?: string; placeholder?: string; ok?: string; danger?: boolean; type?: string; minlength?: number; resolve: (value: any) => void; id: number; }
export interface Job { id: number; filename: string; status: string; error?: string; doc_id?: number | null; can_retry?: boolean; }
export interface SavedView { id: number; name: string; query: string; route: string; count: number; }
export interface Stats { inbox?: number; documents?: number; expiring?: number; trash?: number; failed?: number; [key: string]: number | undefined; }
export interface StoreState {
  ready: boolean; setup: boolean; down?: boolean; user: User | null; llm: boolean;
  labels: { tag: Label[]; correspondent: Label[]; doctype: Label[] }; folders: Folder[];
  meta: boolean; stats: Stats; route: Route; docs: Doc[]; total: number; loading: boolean;
  amountTotal: number | null; cur: number; picked: Set<number>; fresh: Set<number>;
  views: SavedView[]; review: boolean; scan: boolean; jobs: Job[]; toasts: Toast[];
  modal: string | null; palette: boolean; grid: boolean; menu: boolean; jobsOpen: boolean;
  open: Set<number>; dialog: DialogConfig | null; sheet: string | null; install: any;
  online: boolean; [key: string]: any;
}
