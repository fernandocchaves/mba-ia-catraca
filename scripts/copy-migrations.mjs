// Copia os arquivos .sql de src/db/migrations para dist/db/migrations após o tsc.
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist/db/migrations', { recursive: true });
cpSync('src/db/migrations', 'dist/db/migrations', { recursive: true });
