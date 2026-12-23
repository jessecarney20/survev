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

/**
 * The faces, normals and pattern coordinates of a net.
 * With `seam` the points where the pattern starts and ends are there twice, so that it closes.
 */
export function completeNet(row: NetRow, points: Int16Array, grid: number, seam: boolean): Skin {
    const [sides, rings, start, end, loop, turns16, , first, count] = row;
    const at = (i: number, k: number) => points[(first + i) * 3 + k] / grid;
    // where each ring starts, and how many points it has
    const base: number[] = [];
    const size: number[] = [];
    let n = 0;
    for (let r = 0; r < rings; r++) {
        base.push(n);
        size.push((r === 0 && start === 2) || (r === rings - 1 && end === 2) ? 1 : sides);
        n += size[r];
    }
    const startCap = start === 1 ? n++ : -1;
    const endCap = end === 1 ? n++ : -1;
    if (n !== count) throw new Error(`a net of ${n} points has ${count}`);

    // the faces, as triangles of the net's own points
    const faces: number[] = [];
    const steps = rings - 1 + (loop ? 1 : 0);
    for (let r = 0; r < steps; r++) {
        const k = (r + 1) % rings;
        const a = base[r];
        const b = base[k];
        for (let s = 0; s < sides; s++) {
            const t = (s + 1) % sides;
            if (size[r] === 1) faces.push(a, b + t, b + s);
            else if (size[k] === 1) faces.push(a + s, a + t, b);
            else faces.push(a + s, a + t, b + t, a + s, b + t, b + s);
        }
    }
    for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides;
        if (startCap >= 0) faces.push(base[0] + t, base[0] + s, startCap);
        if (endCap >= 0) faces.push(base[rings - 1] + s, base[rings - 1] + t, endCap);
    }

    // which way is out: a skin that is right side out holds a positive volume
    const normals = new Float32Array(count * 3);
    let volume = 0;
    for (let i = 0; i < faces.length; i += 3) {
        const [p, q, r] = [faces[i], faces[i + 1], faces[i + 2]];
        const ax = at(p, 0), ay = at(p, 1), az = at(p, 2);
        const ux = at(q, 0) - ax, uy = at(q, 1) - ay, uz = at(q, 2) - az;
        const vx = at(r, 0) - ax, vy = at(r, 1) - ay, vz = at(r, 2) - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        volume += ax * nx + ay * ny + az * nz;
        for (const j of [p, q, r]) {
            normals[j * 3] += nx;
            normals[j * 3 + 1] += ny;
            normals[j * 3 + 2] += nz;
        }
    }
    const out = volume < 0 ? -1 : 1;
    for (let i = 0; i < count; i++) {
        const l = out / (Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1);
        for (let k = 0; k < 3; k++) normals[i * 3 + k] *= l;
    }
    if (out < 0) {
        for (let i = 0; i < faces.length; i += 3) {
            const q = faces[i + 1];
            faces[i + 1] = faces[i + 2];
            faces[i + 2] = q;
        }
    }

    // how far along each ring lies
    const along = [0];
    for (let r = 1; r <= steps; r++) {
        const a = r - 1;
        const b = r % rings;
        let sum = 0;
        for (let s = 0; s < sides; s++) {
            const p = base[a] + (s % size[a]);
            const q = base[b] + (s % size[b]);
            sum += Math.hypot(at(p, 0) - at(q, 0), at(p, 1) - at(q, 1), at(p, 2) - at(q, 2));
        }
        along.push(along[r - 1] + sum / sides);
    }
    const turns = turns16 / 16;

    if (!seam) {
        const uv = new Float32Array(count * 2);
        for (let r = 0; r < rings; r++) {
            for (let s = 0; s < size[r]; s++) {
                uv[(base[r] + s) * 2] = size[r] === 1 ? turns / 2 : (turns * s) / sides;
                uv[(base[r] + s) * 2 + 1] = along[r];
            }
        }
        if (startCap >= 0) uv[startCap * 2] = turns / 2;
        if (endCap >= 0) uv.set([turns / 2, along[rings - 1]], endCap * 2);
        return {
            count,
            from: Uint16Array.from({ length: count }, (_, i) => i),
            normal: normals,
            uv,
            index: Uint16Array.from(faces),
        };
    }

    // with the seam: every full ring has its first point once more at its end,
    // and a loop its first ring once more
    const from: number[] = [];
    const uvs: number[] = [];
    const shown = rings + (loop ? 1 : 0);
    const at2: number[] = [];
    for (let r = 0; r < shown; r++) {
        const q = r % rings;
        at2.push(from.length);
        if (size[q] === 1) {
            // one for each side, so that the pattern does not fan out
            for (let s = 0; s < sides; s++) {
                from.push(base[q]);
                uvs.push((turns * (s + 0.5)) / sides, along[r]);
            }
        } else {
            for (let s = 0; s <= sides; s++) {
                from.push(base[q] + (s % sides));
                uvs.push((turns * s) / sides, along[r]);
            }
        }
    }
    const index: number[] = [];
    const add = (a: number, b: number, c: number) => (out < 0 ? index.push(a, c, b) : index.push(a, b, c));
    for (let r = 0; r < steps; r++) {
        const a = at2[r];
        const b = at2[r + 1];
        const k = (r + 1) % rings;
        for (let s = 0; s < sides; s++) {
            if (size[r] === 1) add(a + s, b + s + 1, b + s);
            else if (size[k] === 1) add(a + s, a + s + 1, b + s);
            else {
                add(a + s, a + s + 1, b + s + 1);
                add(a + s, b + s + 1, b + s);
            }
        }
    }
    for (
        const [cap, r, last] of [[startCap, 0, false], [endCap, rings - 1, true]] as Array<[number, number, boolean]>
    ) {
        if (cap < 0) continue;
        for (let s = 0; s < sides; s++) {
            const m = from.length;
            from.push(cap);
            uvs.push((turns * (s + 0.5)) / sides, along[r]);
            if (last) add(at2[r] + s, at2[r] + s + 1, m);
            else add(at2[r] + s + 1, at2[r] + s, m);
        }
    }
    const normal = new Float32Array(from.length * 3);
    for (let i = 0; i < from.length; i++) {
        for (let k = 0; k < 3; k++) normal[i * 3 + k] = normals[from[i] * 3 + k];
    }
    return {
        count: from.length,
        from: Uint16Array.from(from),
        normal,
        uv: Float32Array.from(uvs),
        index: Uint16Array.from(index),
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

/** Puts together everything someone wears. `paint` gives the number of a material; `fine`: for close-ups. */
export function assemble(
    file: PeopleFile,
    wears: Wear[],
    hide: ReadonlySet<string>,
    paint: (material: Material) => number,
    fine = false,
): Model {
    const { head, points, bytes } = file;
    const picked: Array<{ part: PartRow; net: Fine; skin: Skin; material: Material; wear: Wear; order: number }> = [];
    for (const wear of wears) {
        const figure = head.figures[wear.figure];
        if (!figure) continue;
        for (const part of figure.parts) {
            if (hide.has(part[5])) continue;
            let material = head.materials[part[3]];
            const color = material.n ? wear.colors?.[material.n] : undefined;
            if (color !== undefined) material = { ...material, c: `#${color.toString(16).padStart(6, "0")}` };
            const order = part[4] === 1 ? 2 : part[5] === "legs" ? 0 : 1;
            const row = head.nets[part[0]];
            const from = (start: number, at: number) => bytes.subarray(start + at, start + at + row[8]);
            const lights = from(head.lights, part[6]);
            const soft = part[7] < 0 ? null : from(head.soft, part[7]);
            const net = fine ? refineNet(row, points, lights, soft) : { row, points, lights, soft };
            picked.push({
                part,
                net,
                skin: completeNet(net.row, net.points, head.grid, !!material.p),
                material,
                wear,
                order,
            });
        }
    }
    picked.sort((a, b) => a.order - b.order);

    let count = 0;
    let faces = 0;
    for (const { skin } of picked) {
        count += skin.count;
        faces += skin.index.length;
    }
    if (count > 65535 && !fine) throw new Error("a figure with too many points");
    const vertices = new ArrayBuffer(count * VERTEX_BYTES);
    const i16 = new Int16Array(vertices);
    const u8 = new Uint8Array(vertices);
    const i8 = new Int8Array(vertices);
    const u16 = new Uint16Array(vertices);
    const f32 = new Float32Array(vertices);
    const index = fine ? new Uint32Array(faces) : new Uint16Array(faces);
    const sizes = [0, 0, 0];
    let v = 0;
    let f = 0;
    for (const { part, net, skin, material, wear, order } of picked) {
        const { row, points, lights, soft } = net;
        const number = paint(material);
        const wide = wear.wide ?? 1;
        const [su, sv] = material.s ?? [1, 1];
        for (let i = 0; i < skin.count; i++) {
            const p = skin.from[i];
            const o = (v + i) * VERTEX_BYTES;
            const q = (row[7] + p) * 3;
            // where it is
            i16[o / 2] = points[q] * wide;
            i16[o / 2 + 1] = points[q + 1] * wide;
            i16[o / 2 + 2] = points[q + 2];
            // how much light reaches it, and how much of the first bone it follows
            u8[o + 6] = lights[p];
            u8[o + 7] = soft ? soft[p] : 255;
            // which way it faces, and whether its faces are flat
            for (let k = 0; k < 3; k++) i8[o + 8 + k] = Math.round(skin.normal[i * 3 + k] * 127);
            i8[o + 11] = row[6] ? 127 : 0;
            u8[o + 12] = part[1];
            u8[o + 13] = part[2];
            u16[(o + 14) / 2] = number;
            f32[(o + 16) / 4] = skin.uv[i * 2] * su;
            f32[(o + 20) / 4] = skin.uv[i * 2 + 1] * sv;
        }
        for (let i = 0; i < skin.index.length; i++) index[f + i] = v + skin.index[i];
        v += skin.count;
        f += skin.index.length;
        sizes[order] += skin.index.length;
    }
    return { vertices, count, index, legs: sizes[0], under: sizes[1], over: sizes[2] };
}
