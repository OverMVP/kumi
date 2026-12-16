import type { Result } from "../src/result";

export interface StoreStorage<State extends object> {
    read(this: void): Result<Partial<State> | undefined>;
    write(this: void, snapshot: Readonly<State>): Result<void>;
    /** Optional atomic patch. Called for concrete changes after the initial snapshot is complete. */
    writeFields?(this: void, changes: Partial<State>): Result<void>;
    /** Reserve the storage for one open store. Return the release callback, or fail when another store holds it. */
    claim?(this: void, owner: string): Result<(this: void) => void>;
}
