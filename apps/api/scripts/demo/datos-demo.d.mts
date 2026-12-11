// Tipos de datos-demo.mjs para el test de integración (V120).
import type { Client, PoolClient } from 'pg';

type Db = Pick<Client | PoolClient, 'query'>;

export declare const DOMINIO: string;
export declare const CUENTAS: { clave: string; email: string; nombre: string; rol?: 'admin'; uso: string }[];
export declare function cuit(prefijo: string, cuerpo: number): string;
export declare function hayDemo(db: Db): Promise<boolean>;
export declare function sembrarDemo(db: Db, opciones: { hashContrasena: string; hoy?: Date }): Promise<Record<string, number>>;
export declare function limpiarDemo(db: Db): Promise<Record<string, number>>;
