import { primitives, utils, Mesh, Node, MeshRenderer, Material, Layers } from 'cc';

export type UV = [number, number, number, number]; // u0, v0, u1, v1
const FULL: UV = [0, 0, 1, 1];
export interface Geo { positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[]; }

function paint (src: any, uv: UV, ox: number, oy: number, oz: number, tint: number): Geo {
    const g: Geo = { positions: src.positions.slice(), normals: src.normals.slice(), uvs: src.uvs.slice(), colors: [], indices: src.indices.slice() };
    for (let i = 0, n = g.positions.length / 3; i < n; i++) {
        g.positions[i * 3] += ox; g.positions[i * 3 + 1] += oy; g.positions[i * 3 + 2] += oz;
        g.uvs[i * 2] = uv[0] + (uv[2] - uv[0]) * Math.min(1, Math.max(0, g.uvs[i * 2]));
        g.uvs[i * 2 + 1] = uv[1] + (uv[3] - uv[1]) * Math.min(1, Math.max(0, g.uvs[i * 2 + 1]));
        const ny = g.normals[i * 3 + 1], nz = g.normals[i * 3 + 2];
        const f = tint * Math.min(1, 0.72 + 0.28 * Math.max(0, ny) - 0.3 * Math.max(0, -ny) + 0.14 * Math.max(0, nz));
        g.colors.push(f, f, f, 1);
    }
    return g;
}
export const box = (w: number, h: number, l: number, uv: UV = FULL, x = 0, y = 0, z = 0, tint = 1): Geo => paint(primitives.box({ width: w, height: h, length: l }), uv, x, y, z, tint);
export const ball = (r: number, segments: number, uv: UV = FULL, x = 0, y = 0, z = 0, tint = 1): Geo => paint(primitives.sphere(r, { segments }), uv, x, y, z, tint);

export function merge (...parts: Geo[]): Geo {
    const out: Geo = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
    for (const p of parts) {
        const base = out.positions.length / 3;
        out.positions = out.positions.concat(p.positions); out.normals = out.normals.concat(p.normals);
        out.uvs = out.uvs.concat(p.uvs); out.colors = out.colors.concat(p.colors);
        out.indices = out.indices.concat(p.indices.map((i) => i + base));
    }
    return out;
}
export const toMesh = (g: Geo): Mesh => utils.MeshUtils.createMesh(g as any);

export function meshNode (name: string, mesh: Mesh, mat: Material, parent: Node): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.DEFAULT;
    const mr = n.addComponent(MeshRenderer);
    mr.mesh = mesh;
    mr.setSharedMaterial(mat, 0);
    n.parent = parent;
    return n;
}
