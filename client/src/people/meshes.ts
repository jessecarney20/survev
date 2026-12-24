//
// The figures' models. client/art/prismfall3d/people.py writes them all into one file, as
// rings of points ("nets"): the faces, the way they face and the coordinates of their patterns
// follow from the rings, so they are worked out here instead of being sent.
// Nothing in here needs a browser.
//

/** how many numbers of `Net` the file has for each */
type NetRow = [
    sides: number,
    rings: number,
    /** 0 open, 1 closed with a fan of faces, 2 the ring is a single point */
    start: number,
    end: number,
    loop: number,
    /** how often the pattern goes round, in sixteenths */
    turns: number,
    flat: number,
    first: number,
    count: number,
];

type PartRow = [
    net: number,
    bone: number,
    other: number,
    material: number,
    /** 0 under the weapon, 1 over it */
    layer: number,
    group: string,
    lights: number,
    soft: number,
];

/** what something is made of: people.py surf() */
export interface Material {
    /** colour, and the pattern's second and third one */
    c: string;
    d?: string;
    e?: string;
    /** the pattern and how often it repeats */
    p?: string;
    s?: [number, number];
    /** roughness, metal, how fuzzy its edge is, clear coat, its own light */
    r: number;
    m: number;
    h: number;
    k: number;
    g: number;
    /** how the light treats it: 0 plain, 1 skin, 2 hair, 3 gem */
    t: number;
    /** a name by which it may get another colour */
    n?: string;
}

export interface FigureRow {
    parts: PartRow[];
    /** height of the eyes in the head, for blinking, and of the mouth, for a smile */
    eyes?: number;
    mouth?: number;
    /** where a cape or a scarf bends, and where a bobble hangs */
    tail?: Array<[number, number, number]>;
    bob?: [number, number, number];
    /** how slim the body is, for the vest worn over it */
    slim?: number;
    /** the colour of a backpack that goes with it */
    pack?: string;
    /** how far it reaches without the arms, in units: from its middle, up on the screen, and with its shadow */
    span: [number, number, number];
}

interface Head {
    bones: string[];
    grid: number;
    materials: Material[];
    nets: NetRow[];
    figures: Record<string, FigureRow>;
    lights: number;
    soft: number;
}

export interface PeopleFile {
    head: Head;
    points: Int16Array;
    bytes: Uint8Array;
    /** what has been worn lately, ready to be put together: see `piecesOf` */
    pieces: Map<string, Piece[]>;
}

export function readPeople(data: ArrayBuffer): PeopleFile {
    const view = new DataView(data);
    if (data.byteLength < 8 || view.getUint32(0, false) !== 0x50504c31) throw new Error("not a file of figures");
    const length = view.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, length))) as Head;
    const start = 8 + length;
    return {
        head,
        points: new Int16Array(data, start, head.lights / 2),
        bytes: new Uint8Array(data, start),
        pieces: new Map(),
    };
}

/** a net with everything that follows from its rings */
export interface Skin {
    count: number;
    /** for each point: which one of the net it is (the seam has some twice) */
    from: Uint16Array;
    normal: Float32Array;
    uv: Float32Array;
    index: Uint16Array;
}

/** what `complete` works in */
const room = {
    points: 0,
    at: new Float64Array(),
    along: new Float64Array(),
    base: new Int32Array(),
    size: new Int32Array(),
    at2: new Int32Array(),
    faces: new Uint16Array(),
    normals: new Float32Array(),
    from: new Uint16Array(),
    normal: new Float32Array(),
    uv: new Float32Array(),
    index: new Uint16Array(),
};

function makeRoom(points: number) {
    if (points <= room.points) return;
    room.points = points = Math.max(4096, points * 2);
    room.at = new Float64Array(points * 3);
    room.along = new Float64Array(points);
    for (const name of ["base", "size", "at2"] as const) room[name] = new Int32Array(points);
    for (const name of ["faces", "index"] as const) room[name] = new Uint16Array(points * 6);
    for (const name of ["normals", "normal"] as const) room[name] = new Float32Array(points * 3);
    room.from = new Uint16Array(points);
    room.uv = new Float32Array(points * 2);
}

/**
 * The faces, normals and pattern coordinates of a net.
 * With `seam` the points where the pattern starts and ends are there twice, so that it closes.
 */
export function completeNet(row: NetRow, points: Int16Array, grid: number, seam: boolean): Skin {
    const { count, from, normal, uv, index } = complete(row, points, grid, seam);
    return { count, from: from.slice(), normal: normal.slice(), uv: uv.slice(), index: index.slice() };
}

/**
 * The same, good until it is called again: somebody who comes into view has a hundred nets, all in
 * one frame, so everything is worked out in memory that is there already.
 */
function complete(row: NetRow, points: Int16Array, grid: number, seam: boolean): Skin {
    const [sides, rings, start, end, loop, turns16, , first, count] = row;
    // (a ring more and a point more in each for the seam, and both ends)
    makeRoom((rings + 3) * (sides + 1) + 2);
    const { at, along, base, size, at2, faces, normals, from, normal, uv, index } = room;
    for (let i = 0; i < count * 3; i++) at[i] = points[first * 3 + i] / grid;
    // where each ring starts, and how many points it has
    let n = 0;
    for (let r = 0; r < rings; r++) {
        base[r] = n;
        size[r] = (r === 0 && start === 2) || (r === rings - 1 && end === 2) ? 1 : sides;
        n += size[r];
    }
    const startCap = start === 1 ? n++ : -1;
    const endCap = end === 1 ? n++ : -1;
    if (n !== count) throw new Error(`a net of ${n} points has ${count}`);

    // the faces, as triangles of the net's own points
    const steps = rings - 1 + (loop ? 1 : 0);
    let f = 0;
    for (let r = 0; r < steps; r++) {
        const k = (r + 1) % rings;
        const a = base[r];
        const b = base[k];
        for (let s = 0; s < sides; s++) {
            const t = (s + 1) % sides;
            if (size[r] === 1) {
                faces[f++] = a;
                faces[f++] = b + t;
                faces[f++] = b + s;
            } else {
                faces[f++] = a + s;
                faces[f++] = a + t;
                if (size[k] === 1) {
                    faces[f++] = b;
                } else {
                    faces[f++] = b + t;
                    faces[f++] = a + s;
                    faces[f++] = b + t;
                    faces[f++] = b + s;
                }
            }
        }
    }
    for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides;
        if (startCap >= 0) {
            faces[f++] = base[0] + t;
            faces[f++] = base[0] + s;
            faces[f++] = startCap;
        }
        if (endCap >= 0) {
            faces[f++] = base[rings - 1] + s;
            faces[f++] = base[rings - 1] + t;
            faces[f++] = endCap;
        }
    }

    // which way is out: a skin that is right side out holds a positive volume
    normals.fill(0, 0, count * 3);
    let volume = 0;
    for (let i = 0; i < f; i += 3) {
        const p = faces[i] * 3, q = faces[i + 1] * 3, r = faces[i + 2] * 3;
        const ax = at[p], ay = at[p + 1], az = at[p + 2];
        const ux = at[q] - ax, uy = at[q + 1] - ay, uz = at[q + 2] - az;
        const vx = at[r] - ax, vy = at[r + 1] - ay, vz = at[r + 2] - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        volume += ax * nx + ay * ny + az * nz;
        normals[p] += nx;
        normals[p + 1] += ny;
        normals[p + 2] += nz;
        normals[q] += nx;
        normals[q + 1] += ny;
        normals[q + 2] += nz;
        normals[r] += nx;
        normals[r + 1] += ny;
        normals[r + 2] += nz;
    }
    const out = volume < 0 ? -1 : 1;
    for (let i = 0; i < count * 3; i += 3) {
        const x = normals[i], y = normals[i + 1], z = normals[i + 2];
        const l = out / (Math.sqrt(x * x + y * y + z * z) || 1);
        normals[i] = x * l;
        normals[i + 1] = y * l;
        normals[i + 2] = z * l;
    }

    // how far along each ring lies
    along[0] = 0;
    for (let r = 1; r <= steps; r++) {
        const a = r - 1;
        const b = r % rings;
        let sum = 0;
        for (let s = 0; s < sides; s++) {
            const p = (base[a] + (s % size[a])) * 3;
            const q = (base[b] + (s % size[b])) * 3;
            const x = at[p] - at[q], y = at[p + 1] - at[q + 1], z = at[p + 2] - at[q + 2];
            sum += Math.sqrt(x * x + y * y + z * z);
        }
        along[r] = along[r - 1] + sum / sides;
    }
    const turns = turns16 / 16;

    if (!seam) {
        if (out < 0) {
            for (let i = 0; i < f; i += 3) {
                const q = faces[i + 1];
                faces[i + 1] = faces[i + 2];
                faces[i + 2] = q;
            }
        }
        for (let r = 0; r < rings; r++) {
            for (let s = 0; s < size[r]; s++) {
                uv[(base[r] + s) * 2] = size[r] === 1 ? turns / 2 : (turns * s) / sides;
                uv[(base[r] + s) * 2 + 1] = along[r];
            }
        }
        if (startCap >= 0) {
            uv[startCap * 2] = turns / 2;
            uv[startCap * 2 + 1] = 0;
        }
        if (endCap >= 0) {
            uv[endCap * 2] = turns / 2;
            uv[endCap * 2 + 1] = along[rings - 1];
        }
        for (let i = 0; i < count; i++) from[i] = i;
        return {
            count,
            from: from.subarray(0, count),
            normal: normals.subarray(0, count * 3),
            uv: uv.subarray(0, count * 2),
            index: faces.subarray(0, f),
        };
    }

    // with the seam: every full ring has its first point once more at its end,
    // and a loop its first ring once more
    const shown = rings + (loop ? 1 : 0);
    let m = 0;
    for (let r = 0; r < shown; r++) {
        const q = r % rings;
        at2[r] = m;
        const point = size[q] === 1;
        // (a single point is there once for each side, so that the pattern does not fan out)
        const last = point ? sides - 1 : sides;
        for (let s = 0; s <= last; s++) {
            from[m] = point ? base[q] : base[q] + (s % sides);
            uv[m * 2] = (turns * (point ? s + 0.5 : s)) / sides;
            uv[m * 2 + 1] = along[r];
            m++;
        }
    }
    let o = 0;
    // (inside out: the second and the third corner change places)
    const second = out < 0 ? 2 : 1;
    const third = 3 - second;
    for (let r = 0; r < steps; r++) {
        const a = at2[r];
        const b = at2[r + 1];
        const k = (r + 1) % rings;
        for (let s = 0; s < sides; s++) {
            if (size[r] === 1) {
                index[o] = a + s;
                index[o + second] = b + s + 1;
                index[o + third] = b + s;
                o += 3;
            } else {
                index[o] = a + s;
                index[o + second] = a + s + 1;
                index[o + third] = size[k] === 1 ? b + s : b + s + 1;
                o += 3;
                if (size[k] !== 1) {
                    index[o] = a + s;
                    index[o + second] = b + s + 1;
                    index[o + third] = b + s;
                    o += 3;
                }
            }
        }
    }
    for (let side = 0; side < 2; side++) {
        const cap = side ? endCap : startCap;
        const r = side ? rings - 1 : 0;
        if (cap < 0) continue;
        for (let s = 0; s < sides; s++) {
            from[m] = cap;
            uv[m * 2] = (turns * (s + 0.5)) / sides;
            uv[m * 2 + 1] = along[r];
            index[o] = at2[r] + s + (side ? 0 : 1);
            index[o + second] = at2[r] + s + (side ? 1 : 0);
            index[o + third] = m++;
            o += 3;
        }
    }
    for (let i = 0; i < m; i++) {
        const p = from[i] * 3;
        normal[i * 3] = normals[p];
        normal[i * 3 + 1] = normals[p + 1];
        normal[i * 3 + 2] = normals[p + 2];
    }
    return {
        count: m,
        from: from.subarray(0, m),
        normal: normal.subarray(0, m * 3),
        uv: uv.subarray(0, m * 2),
        index: index.subarray(0, o),
    };
}

/** a net, its points, and what belongs to each of them: how much light, how much of the first bone */
interface Fine {
    row: NetRow;
    points: Int16Array;
    lights: Uint8Array;
    soft: Uint8Array | null;
}

/**
 * The same net with twice as many sides and rings, for when somebody is as big as on the start
 * screen: the new points lie where a round skin would have them, going by which way the ones next
 * to them face. (Nets whose faces are meant to be flat stay as they are.)
 */
export function refineNet(row: NetRow, points: Int16Array, lights: Uint8Array, soft: Uint8Array | null): Fine {
    const [sides, rings, start, end, loop, , flat, first, count] = row;
    const old = points.subarray(first * 3, (first + count) * 3);
    if (flat) return { row: [...row.slice(0, 7), 0, count] as NetRow, points: old, lights, soft };
    const { normal } = completeNet([...row.slice(0, 7), 0, count] as NetRow, old, 1, false);
    const point = (r: number) => (r === 0 && start === 2) || (r === rings - 1 && end === 2);
    const wide = sides * 2;
    const high = loop ? rings * 2 : rings * 2 - 1;
    const total = high * wide - (point(0) ? wide - 1 : 0) - (point(rings - 1) ? wide - 1 : 0) + +(start === 1)
        + +(end === 1);
    const at = new Float32Array(total * 3);
    const way = new Float32Array(total * 3);
    const light = new Float32Array(total);
    const follow = new Float32Array(total);
    /** the point `o` between two others */
    const between = (o: number, a: number, b: number) => {
        let toA = 0;
        let toB = 0;
        for (let k = 0; k < 3; k++) {
            const d = at[b * 3 + k] - at[a * 3 + k];
            toA += d * way[a * 3 + k];
            toB += d * way[b * 3 + k];
        }
        let length = 0;
        for (let k = 0; k < 3; k++) {
            const na = way[a * 3 + k];
            const nb = way[b * 3 + k];
            at[o * 3 + k] = (at[a * 3 + k] + at[b * 3 + k]) / 2 + (toB * nb - toA * na) / 8;
            way[o * 3 + k] = na + nb;
            length += (na + nb) ** 2;
        }
        length = Math.sqrt(length) || 1;
        for (let k = 0; k < 3; k++) way[o * 3 + k] /= length;
        light[o] = (light[a] + light[b]) / 2;
        follow[o] = (follow[a] + follow[b]) / 2;
    };
    const copy = (o: number, i: number) => {
        for (let k = 0; k < 3; k++) {
            at[o * 3 + k] = old[i * 3 + k];
            way[o * 3 + k] = normal[i * 3 + k];
        }
        light[o] = lights[i];
        follow[o] = soft ? soft[i] : 255;
    };
    // where the new rings start
    const base: number[] = [];
    let n = 0;
    for (let r = 0; r < high; r++) {
        base.push(n);
        n += (r === 0 && point(0)) || (r === high - 1 && point(rings - 1)) ? 1 : wide;
    }
    // the rings there are, with a point more between every two
    let i = 0;
    for (let r = 0; r < rings; r++) {
        const o = base[r * 2];
        if (point(r)) {
            copy(o, i++);
            continue;
        }
        for (let s = 0; s < sides; s++) copy(o + s * 2, i + s);
        for (let s = 0; s < sides; s++) between(o + s * 2 + 1, o + s * 2, o + ((s * 2 + 2) % wide));
        i += sides;
    }
    // and one between every two of them
    for (let r = 1; r < high; r += 2) {
        const a = base[r - 1];
        const next = (r + 1) % high;
        const b = base[next];
        const oneA = r === 1 && point(0);
        const oneB = next === high - 1 && point(rings - 1);
        for (let s = 0; s < wide; s++) between(base[r] + s, oneA ? a : a + s, oneB ? b : b + s);
    }
    if (start === 1) copy(n++, i++);
    if (end === 1) copy(n++, i++);
    const round = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
    return {
        row: [wide, high, start, end, loop, row[5], 0, 0, total],
        points: Int16Array.from(at, round),
        lights: Uint8Array.from(light, Math.round),
        soft: soft && Uint8Array.from(follow, Math.round),
    };
}

/** one piece of what someone wears: the clothes, a helmet, a vest … */
export interface Wear {
    figure: string;
    /** other colours for materials with a name */
    colors?: Record<string, number>;
    /** wider or narrower than the model, to lie on slimmer or thicker clothes */
    wide?: number;
}

/** a whole person in one piece of memory, ready for the graphics card */
export interface Model {
    vertices: ArrayBuffer;
    count: number;
    index: Uint16Array | Uint32Array;
    /** how many of `index` are legs, then everything else under the weapon, then what is over it */
    legs: number;
    under: number;
    over: number;
}

export const VERTEX_BYTES = 24;

/** a part the way the graphics card wants it, but for the number of its material */
interface Piece {
    count: number;
    vertices: Uint8Array;
    index: Uint16Array;
}

function makePiece(head: Head, part: PartRow, net: Fine, wide: number): Piece {
    const material = head.materials[part[3]];
    const { row, points, lights, soft } = net;
    const { count, from, normal, uv, index } = complete(row, points, head.grid, !!material.p);
    const vertices = new Uint8Array(count * VERTEX_BYTES);
    const i8 = new Int8Array(vertices.buffer);
    const i16 = new Int16Array(vertices.buffer);
    const f32 = new Float32Array(vertices.buffer);
    const first = row[7];
    const flat = row[6] ? 127 : 0;
    const bone = part[1];
    const other = part[2];
    const [su, sv] = material.s ?? [1, 1];
    for (let i = 0; i < count; i++) {
        const p = from[i];
        const o = i * VERTEX_BYTES;
        const q = (first + p) * 3;
        // where it is
        i16[o >> 1] = points[q] * wide;
        i16[(o >> 1) + 1] = points[q + 1] * wide;
        i16[(o >> 1) + 2] = points[q + 2];
        // how much light reaches it, and how much of the first bone it follows
        vertices[o + 6] = lights[p];
        vertices[o + 7] = soft ? soft[p] : 255;
        // which way it faces, and whether its faces are flat
        i8[o + 8] = Math.round(normal[i * 3] * 127);
        i8[o + 9] = Math.round(normal[i * 3 + 1] * 127);
        i8[o + 10] = Math.round(normal[i * 3 + 2] * 127);
        i8[o + 11] = flat;
        vertices[o + 12] = bone;
        vertices[o + 13] = other;
        f32[(o >> 2) + 4] = uv[i * 2] * su;
        f32[(o >> 2) + 5] = uv[i * 2 + 1] * sv;
    }
    return { count, vertices, index: index.slice() };
}

/** the outfits, helmets and vests whose pieces are kept: a new helmet should not take a whole new person */
const KEPT = 40;

function piecesOf(file: PeopleFile, { figure, wide = 1 }: Wear): Piece[] {
    const { head, points, bytes, pieces } = file;
    const key = `${figure} ${wide}`;
    let all = pieces.get(key);
    if (all) {
        // (the last one that was used is the last one to go)
        pieces.delete(key);
    } else {
        all = head.figures[figure].parts.map((part) => makePiece(head, part, netOf(head, points, bytes, part), wide));
        for (const old of pieces.keys()) {
            if (pieces.size < KEPT) break;
            pieces.delete(old);
        }
    }
    pieces.set(key, all);
    return all;
}

function netOf(head: Head, points: Int16Array, bytes: Uint8Array, part: PartRow): Fine {
    const row = head.nets[part[0]];
    const from = (start: number, at: number) => bytes.subarray(start + at, start + at + row[8]);
    return { row, points, lights: from(head.lights, part[6]), soft: part[7] < 0 ? null : from(head.soft, part[7]) };
}

/** Puts together everything someone wears. `paint` gives the number of a material; `fine`: for close-ups. */
export function assemble(
    file: PeopleFile,
    wears: Wear[],
    hide: ReadonlySet<string>,
    paint: (material: Material) => number,
    fine = false,
): Model {
    const { head, points, bytes } = file;
    const picked: Array<{ piece: Piece; number: number; order: number }> = [];
    let count = 0;
    let faces = 0;
    for (const wear of wears) {
        const figure = head.figures[wear.figure];
        if (!figure) continue;
        const pieces = fine ? null : piecesOf(file, wear);
        figure.parts.forEach((part, i) => {
            if (hide.has(part[5])) return;
            let piece = pieces?.[i];
            if (!piece) {
                const { row, lights, soft } = netOf(head, points, bytes, part);
                piece = makePiece(head, part, refineNet(row, points, lights, soft), wear.wide ?? 1);
            }
            let material = head.materials[part[3]];
            const color = material.n ? wear.colors?.[material.n] : undefined;
            if (color !== undefined) material = { ...material, c: `#${color.toString(16).padStart(6, "0")}` };
            const order = part[4] === 1 ? 2 : part[5] === "legs" ? 0 : 1;
            picked.push({ piece, number: paint(material), order });
            count += piece.count;
            faces += piece.index.length;
        });
    }
    if (count > 65535 && !fine) throw new Error("a figure with too many points");
    const vertices = new Uint8Array(count * VERTEX_BYTES);
    const u16 = new Uint16Array(vertices.buffer);
    const index = fine ? new Uint32Array(faces) : new Uint16Array(faces);
    const sizes = [0, 0, 0];
    let v = 0;
    let f = 0;
    for (let order = 0; order < 3; order++) {
        for (const { piece, number, order: its } of picked) {
            if (its !== order) continue;
            vertices.set(piece.vertices, v * VERTEX_BYTES);
            const step = VERTEX_BYTES / 2;
            for (let i = 0, o = v * step + 7; i < piece.count; i++, o += step) u16[o] = number;
            const { index: own } = piece;
            for (let i = 0; i < own.length; i++) index[f + i] = own[i] + v;
            v += piece.count;
            f += own.length;
            sizes[order] += own.length;
        }
    }
    return { vertices: vertices.buffer, count, index, legs: sizes[0], under: sizes[1], over: sizes[2] };
}
