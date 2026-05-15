import { Injectable } from '@angular/core';

/**
 * Holds the caregiver’s chosen personal photo URLs for the next Personal Recall game.
 * Cleared when leaving the game back to Brain Games.
 */
@Injectable({ providedIn: 'root' })
export class MemoryRecallPersonalSessionService {
  private sources: string[] | null = null;

  setPersonalGameSources(urls: string[]): void {
    this.sources = urls?.length ? [...urls] : null;
  }

  getPersonalGameSources(): string[] | null {
    if (!this.sources?.length) return null;
    return [...this.sources];
  }

  clear(): void {
    this.sources = null;
  }
}
