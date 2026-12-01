/**
 * Minimal typings for sql.js. The package ships the WASM engine but no bundled
 * TypeScript declarations, so we declare only the surface Lumen uses.
 */
declare module 'sql.js' {
  export interface Statement {
    bind(values?: unknown): boolean;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): boolean;
  }

  export interface Database {
    prepare(sql: string): Statement;
    exec(sql: string): unknown;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | null) => Database;
  }

  export interface SqlJsConfig {
    locateFile?: (file: string) => string;
  }

  export default function initSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic>;
}
