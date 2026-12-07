// The contract between the web app and the 3D office engine (@office/engine).
// The engine draws one business's office from its OfficeManifest and is driven only through this interface.
import type { CharacterDef, OfficeManifest } from './index.ts';

export type CharState = 'idle' | 'working' | 'waiting' | 'success' | 'failed';

export interface OfficeEngine {
  /** The manifest's characters, by id. */
  readonly characters: Record<string, CharacterDef>;
  /** Drives a character: where it goes (working/waiting → its station), its bubble text and badge. */
  setState(id: string, state: CharState, text: string): void;
  /** The boss: at the desk while an interactive Claude Code session is alive. */
  setBoss(s: { inSession: boolean; text?: string }): void;
  /** Highlights a character (or none) and makes the camera follow it. */
  select(id: string | null): void;
  /** Called when the user clicks a character in the office (null = background). */
  onSelect(fn: (id: string | null) => void): void;
  /** Called when the user clicks the bookshelf sign ("Biblioteca · leer"). */
  onLibrary(fn: () => void): void;
  /** Moves the camera to a room ('all' = the whole office). */
  focusRoom(id: string): void;
  rotate(dir: 1 | -1): void;
  lookAt(x: number, z: number, h?: number): void;
  /** Whiteboard counters in the war room. */
  setBoard(counts: { triaged: number; implemented: number; failed: number }): void;
  /** Binders on the bookshelf, one per spec, by status. */
  setBooks(counts: Record<string, number>): void;
  /** The build light in the lab. */
  setBuild(status: 'ok' | 'fail' | null): void;
  dispose(): void;
}

export type CreateOffice = (container: HTMLElement, manifest: OfficeManifest) => OfficeEngine | null;
