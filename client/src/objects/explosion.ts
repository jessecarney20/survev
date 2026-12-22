import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import type { DebugRendererOpts } from "../config.ts";
import { lights } from "../daylight.ts";
import { debugLines } from "../debug/debugLines.ts";
import type { SoundHandle } from "../lib/createJS.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { BlastBarn } from "./blast.ts";
import type { Particle, ParticleBarn } from "./particles.ts";
import type { PlayerBarn } from "./player.ts";

class PhysicsParticle {
    active: boolean;
    pos!: Vec2;
    vel!: Vec2;
    layer!: number;
    particle!: Particle;
    ticker!: number;
    colCount!: number;

    constructor() {
        this.active = false;
    }

    init(pos: Vec2, vel: Vec2, layer: number, particle: Particle) {
        this.pos = v2.copy(pos);
        this.vel = v2.copy(vel);
        this.layer = layer;
        this.particle = particle;
        this.ticker = 0;
        this.colCount = 0;
        this.active = true;
    }

    update(dt: number, map: Map, playerBarn: PlayerBarn) {
        // Move and collide with obstacles
        const posOld = v2.copy(this.pos);
        this.pos = v2.add(this.pos, v2.mul(this.vel, dt));
        this.vel = v2.mul(this.vel, 1 / (1 + dt * 5));

        // Gather colliders
        const colliders = [];
        const obstacles = map.m_obstaclePool.m_getPool();
        for (let i = 0; i < obstacles.length; i++) {
            const obstacle = obstacles[i];
            if (
                obstacle.active
                && !obstacle.dead
                && util.sameLayer(this.layer, obstacle.layer)
            ) {
                colliders.push(obstacle.collider);
            }
        }

        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const player = players[i];
            if (
                player.active
                && !player.m_netData.m_dead
                && util.sameLayer(this.layer, player.layer)
            ) {
                colliders.push(collider.createCircle(player.m_pos, player.m_rad));
            }
        }

        // Intersect with nearest collider
        const cols = [];
        for (let i = 0; i < colliders.length; i++) {
            const res = collider.intersectSegment(colliders[i], posOld, this.pos);
            if (res) {
                const dist = v2.length(v2.sub(res.point, posOld));
                cols.push({
                    point: res.point,
                    normal: res.normal,
                    dist,
                });
            }
        }
        cols.sort((a, b) => {
            return a.dist - b.dist;
        });
        if (cols.length > 0) {
            const col = cols[0];
            const dir = v2.normalizeSafe(this.vel, v2.create(1, 0));
            const spd = v2.length(this.vel);
            const reflectDir = v2.sub(
                dir,
                v2.mul(col.normal, v2.dot(col.normal, dir) * 2),
            );
            // Hacky physics:
            // Apply friction only after the first impact; the idea is to
            // have explosions that happen near walls throw their particles
            // off of the wall at full velocity.
            const friction = this.colCount++ > 0 ? 0.35 : 1;
            this.pos = v2.add(col.point, v2.mul(col.normal, 0.01));
            this.vel = v2.mul(reflectDir, spd * friction);
        }
        this.particle.pos = v2.copy(this.pos);
        this.ticker += dt;
        if (this.ticker >= this.particle.life) {
            this.particle.free();
            this.active = false;
        }
    }
}
class Explosion {
    active!: boolean;
    type!: string;
    done!: boolean;
    pos!: Vec2;
    layer!: number;
    ticker!: number;
    lifetime!: number;
    soundInstance!: SoundHandle | null;
    soundUpdateThrottle!: number;

    constructor() {
        this.active = false;
    }

    init(type: string, pos: Vec2, layer: number) {
        const expType = GameObjectDefs.typeToDef(type, "explosion").explosionEffectType;
        const def = ExplosionEffectDefs[expType];
        this.active = true;
        this.done = false;
        this.type = type;
        this.pos = v2.copy(pos);
        this.layer = layer;
        this.ticker = 0;
        this.lifetime = def.lifetime;
        this.soundInstance = null;
        this.soundUpdateThrottle = 0;
    }

    free() {
        this.active = false;
    }

    update(
        dt: number,
        explosionBarn: ExplosionBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        map: Map,
        camera: Camera,
    ) {
        const expType = GameObjectDefs.typeToDef(this.type, "explosion").explosionEffectType;
        const def = ExplosionEffectDefs[expType];

        if (this.ticker == 0) {
            // Airstrike explosions should not render if they happen indoors
            let renderVisuals = true;
            if (this.type == "explosion_bomb_iron") {
                const col = collider.createCircle(this.pos, 0.5);
                if (map.insideBuildingCeiling(col, true)) {
                    renderVisuals = false;
                }
            }
            // the fireball that was modelled in 3D (blast.ts), or a flash until its pictures are there
            const filmed = renderVisuals && !!def.blast
                && explosionBarn.blasts.add(this.pos, this.layer, def.blast, particleBarn, def.tint);
            if (renderVisuals && !filmed && def.burst.particle) {
                particleBarn.addParticle(
                    def.burst.particle,
                    this.layer,
                    this.pos,
                    v2.create(0, 0),
                    def.burst.scale,
                    0,
                    null,
                );
            }
            if (renderVisuals && def.scatter) {
                for (let i = 0; i < def.scatter.count; i++) {
                    const particle = particleBarn.addParticle(
                        def.scatter.particle,
                        this.layer,
                        this.pos,
                        v2.create(0, 0),
                        1,
                        0,
                        null,
                    );
                    const physPart = explosionBarn.addPhysicsParticle();
                    const vel = v2.randomUnit(util.random(def.scatter.speed.min, def.scatter.speed.max));

                    physPart.init(this.pos, vel, this.layer, particle);
                }
            }
            // a shockwave ring racing out from real blasts (not smoke or flashes)
            // a blast lights up the night around it (daylight.ts); the Cryo Grenade's is ice-blue
            const ball = this.type === "explosion_snowcat_ball";
            const cryo = ball || this.type === "explosion_cryo" || this.type === "explosion_golem_slam";
            const surface = map.getGroundSurface(this.pos, this.layer);
            // (every real blast throws the snow it goes off in)
            const deep = this.layer === 0 && surface.type === "grass"
                && !!map.getMapDef().biome.particles.camera?.includes("snow");
            const heap = def.snow ?? (deep && def.blast && def.blast > 3 ? def.blast * 1.7 : 0);
            const snow = renderVisuals ? heap / (perfMode.enabled ? 3 : 1) : 0;
            for (let i = 0; i < snow; i++) {
                // heaps of it, thrown outward: first the puffs (shaded, so they show on snow), then lumps
                const way = v2.randomUnit();
                const puff = i % 5 < 3;
                particleBarn.addParticle(
                    puff ? "blastSnow" : "snowLump",
                    this.layer,
                    v2.add(this.pos, v2.mul(way, util.random(0, 1.3))),
                    v2.mul(way, puff ? util.random(2, 21) : util.random(8, 25)),
                    puff ? util.random(0.8, 1.35) : util.random(0.8, 1.3),
                );
            }
            // and a crown of it bursting up all the way round
            const jets = snow ? Math.round(snow / 3) : 0;
            const turn = Math.random() * Math.PI * 2;
            for (let i = 0; i < jets; i++) {
                const a = turn + ((i + util.random(-0.35, 0.35)) / jets) * Math.PI * 2;
                const way = v2.create(Math.cos(a), Math.sin(a));
                particleBarn.addParticle(
                    "snowJet",
                    this.layer,
                    v2.add(this.pos, v2.mul(way, 0.9)),
                    v2.mul(way, util.random(20, 34)),
                    util.random(0.85, 1.25),
                    // (screens turn the other way round)
                    -a,
                );
            }
            if (def.fire && renderVisuals) {
                for (let i = 0; i < def.fire / (perfMode.enabled ? 3 : 1); i++) {
                    const way = v2.randomUnit();
                    const kind = ["sledFire", "sledSmoke", "sledEmber"][i % 3];
                    particleBarn.addParticle(
                        kind,
                        this.layer,
                        v2.add(this.pos, v2.mul(way, util.random(0, 2.6))),
                        v2.mul(way, kind === "sledEmber" ? util.random(6, 19) : util.random(1, 8)),
                        kind === "sledEmber" ? 1.6 : 2,
                        kind === "sledFire" ? util.random(-0.3, 0.4) : undefined,
                    );
                }
            }
            if (def.shakeStr > 0) {
                lights.flash(
                    this.pos,
                    this.layer,
                    10 + def.burst.scale * 7,
                    cryo ? 0x8fe6ff : 0xffa24a,
                    1,
                    cryo ? 0.8 : 0.5,
                );
            }
            if (cryo && !ball && renderVisuals && !perfMode.enabled) {
                for (let i = 0; i < 9; i++) {
                    particleBarn.addParticle(
                        "cryoMist",
                        this.layer,
                        this.pos,
                        v2.mul(v2.randomUnit(), util.random(2, 6)),
                    );
                }
            }
            if (renderVisuals && def.shakeStr > 0 && !perfMode.enabled) {
                particleBarn.addParticle(
                    "explosionShockwave",
                    this.layer,
                    this.pos,
                    v2.create(0, 0),
                    def.burst.scale,
                    0,
                    null,
                );
            }
            const sound = surface.type == "water" ? def.burst.sound.water : def.burst.sound.grass;

            let detune = 0;
            if (def.burst.sound.detune != undefined) {
                detune = def.burst.sound.detune;
            }

            let volume = 1;
            if (def.burst.sound.volume != undefined) {
                volume = def.burst.sound.volume;
            }

            this.soundInstance = audioManager.playSound(sound, {
                channel: "sfx",
                soundPos: this.pos,
                layer: this.layer,
                filter: "muffled",
                rangeMult: 2,
                ignoreMinAllowable: true,
                detune,
                volumeScale: volume,
            });

            // Create ripples if in water
            if (surface.type == "water") {
                for (let i = 0; i < def.rippleCount; i++) {
                    const maxRad = def.rippleCount * 0.5;
                    const ripplePos = v2.add(
                        this.pos,
                        v2.randomUnit(util.random(0, maxRad)),
                    );
                    const part = particleBarn.addRippleParticle(
                        ripplePos,
                        this.layer,
                        surface.data.rippleColor,
                    );
                    part.setDelay(i * 0.06);
                }
            }
        }
        if (this.soundInstance && this.soundUpdateThrottle < 0) {
            this.soundUpdateThrottle = 0.1;
            let volume = 1;
            if (def.burst.sound.volume != undefined) {
                volume = def.burst.sound.volume;
            }
            audioManager.updateSound(this.soundInstance, "sfx", this.pos, {
                layer: this.layer,
                filter: "muffled",
                volumeScale: volume,
            });
        } else {
            this.soundUpdateThrottle -= dt;
        }
        this.ticker += dt;
        const shakeT = math.min(this.ticker / def.shakeDur, 1);
        const shakeInt = math.lerp(shakeT, def.shakeStr, 0);
        camera.m_addShake(this.pos, shakeInt);
        if (this.ticker >= this.lifetime) {
            this.active = false;
        }
    }
}
export class ExplosionBarn {
    explosions: Explosion[];
    physicsParticles: PhysicsParticle[];
    /** the fireballs */
    blasts: BlastBarn;

    constructor(renderer: Renderer) {
        this.explosions = [];
        this.physicsParticles = [];
        this.blasts = new BlastBarn(renderer);
    }

    addExplosion(type: string, pos: Vec2, layer: number) {
        let explosion = null;
        for (let i = 0; i < this.explosions.length; i++) {
            if (!this.explosions[i].active) {
                explosion = this.explosions[i];
                break;
            }
        }
        if (!explosion) {
            explosion = new Explosion();
            this.explosions.push(explosion);
        }
        explosion.init(type, pos, layer);
    }

    addPhysicsParticle() {
        let p = null;
        for (let i = 0; i < this.physicsParticles.length; i++) {
            const particle = this.physicsParticles[i];
            if (!particle.active) {
                p = particle;
                break;
            }
        }
        if (!p) {
            p = new PhysicsParticle();
            this.physicsParticles.push(p);
        }
        return p;
    }

    m_update(
        dt: number,
        map: Map,
        playerBarn: PlayerBarn,
        camera: Camera,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        debug: DebugRendererOpts,
    ) {
        for (let i = 0; i < this.explosions.length; i++) {
            const e = this.explosions[i];
            if (e.active) {
                e.update(dt, this, particleBarn, audioManager, map, camera);
                if (!e.active) {
                    e.free();
                }

                if (IS_DEV && debug.explosions) {
                    const def = GameObjectDefs.typeToDef(e.type, "explosion");
                    debugLines.addCircle(e.pos, def.rad.min, 0xff0000, 0);
                    debugLines.addCircle(e.pos, def.rad.max, 0xff9900, 0);
                }
            }
        }
        this.blasts.m_update(dt, camera, particleBarn);
        for (let i = 0; i < this.physicsParticles.length; i++) {
            const p = this.physicsParticles[i];
            if (p.active) {
                p.update(dt, map, playerBarn);
            }
        }
    }
}

export interface ExplotionDef {
    burst: {
        particle: string;
        scale: number;
        sound: {
            grass: string;
            water: string;
            detune?: number;
            volume?: number;
        };
    };
    scatter?: {
        particle: string;
        count: number;
        speed: {
            min: number;
            max: number;
        };
    };
    /** a real fireball (blast.ts), this far across from its middle, in units */
    blast?: number;
    tint?: number;
    /** how much snow it throws up (on snow every fireball throws some) */
    snow?: number;
    /** and how much fire, smoke and embers */
    fire?: number;
    rippleCount: number;
    shakeStr: number;
    shakeDur: number;
    lifetime: number;
}

const ExplosionEffectDefs: Record<string, ExplotionDef> = {
    // a ball from the Snowcat's cannon (snowcat.ts)
    snowcat_ball: {
        burst: {
            particle: "cryoBurst",
            scale: 0.9,
            sound: {
                grass: "cat_ball_01",
                water: "explosion_02",
            },
        },
        snow: 46,
        rippleCount: 10,
        shakeStr: 0.24,
        shakeDur: 0.35,
        lifetime: 2,
    },
    // and the machine itself, blowing up
    snowcat: {
        burst: {
            particle: "explosionBurst",
            scale: 1.7,
            sound: {
                grass: "cat_boom_01",
                water: "cat_boom_01",
            },
        },
        blast: 10.5,
        scatter: {
            particle: "barrelChip",
            count: 26,
            speed: { min: 14, max: 34 },
        },
        snow: 24,
        fire: 24,
        rippleCount: 12,
        shakeStr: 0.5,
        shakeDur: 0.7,
        lifetime: 3,
    },
    frag: {
        burst: {
            particle: "explosionBurst",
            scale: 1,
            sound: {
                grass: "explosion_01",
                water: "explosion_02",
            },
        },
        blast: 7.6,
        rippleCount: 10,
        shakeStr: 0.2,
        shakeDur: 0.35,
        lifetime: 2,
    },
    smoke: {
        burst: {
            particle: "explosionBurst",
            scale: 0,
            sound: {
                grass: "explosion_smoke_01",
                water: "explosion_smoke_01",
            },
        },
        rippleCount: 10,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 6,
    },
    strobe: {
        burst: {
            particle: "explosionBurst",
            scale: 0.25,
            sound: {
                grass: "explosion_04",
                water: "explosion_02",
            },
        },
        blast: 1.8,
        rippleCount: 3,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 2,
    },
    barrel: {
        burst: {
            particle: "explosionBurst",
            scale: 1,
            sound: {
                grass: "explosion_01",
                water: "explosion_02",
            },
        },
        blast: 8,
        rippleCount: 10,
        shakeStr: 0.2,
        shakeDur: 0.35,
        lifetime: 2,
    },
    usas: {
        burst: {
            particle: "explosionUSAS",
            scale: 0.75,
            sound: {
                grass: "explosion_03",
                water: "explosion_02",
            },
        },
        blast: 4.4,
        rippleCount: 10,
        shakeStr: 0.12,
        shakeDur: 0.25,
        lifetime: 1.25,
    },
    rounds: {
        burst: {
            particle: "explosionRounds",
            scale: 0.32,
            sound: {
                grass: "explosion_04",
                water: "explosion_04",
                detune: 500,
                volume: 0.5,
            },
        },
        blast: 1.25,
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    rounds_sg: {
        burst: {
            particle: "explosionRounds",
            scale: 0.32,
            sound: {
                grass: "explosion_04",
                water: "explosion_04",
                detune: 500,
                volume: 0.2,
            },
        },
        blast: 1.1,
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    mirv: {
        burst: {
            particle: "explosionMIRV",
            scale: 1,
            sound: {
                grass: "explosion_01",
                water: "explosion_02",
            },
        },
        blast: 7.6,
        tint: 0xffb7a4,
        rippleCount: 10,
        shakeStr: 0.2,
        shakeDur: 0.35,
        lifetime: 2,
    },
    mirv_mini: {
        burst: {
            particle: "explosionMIRV",
            scale: 0.75,
            sound: {
                grass: "explosion_03",
                water: "explosion_02",
            },
        },
        blast: 5.2,
        tint: 0xffb7a4,
        rippleCount: 3,
        shakeStr: 0.1,
        shakeDur: 0.2,
        lifetime: 1.25,
    },
    martyr_nade: {
        burst: {
            particle: "explosionBurst",
            scale: 0.75,
            sound: {
                grass: "explosion_03",
                water: "explosion_02",
            },
        },
        blast: 6,
        rippleCount: 3,
        shakeStr: 0.1,
        shakeDur: 0.2,
        lifetime: 1.25,
    },
    // the Frost Golem's ground slam: a wider burst of frost and a hard shake
    golem_slam: {
        burst: {
            particle: "cryoBurst",
            scale: 1.5,
            sound: {
                grass: "cryo_blast_01",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "iceShard",
            count: 26,
            speed: {
                min: 10,
                max: 28,
            },
        },
        rippleCount: 8,
        shakeStr: 0.4,
        shakeDur: 0.45,
        lifetime: 2,
    },
    // an Ice Wall breaking through the ground (obstacle.ts adds what each block throws up)
    ice_wall: {
        burst: {
            particle: "",
            scale: 1,
            sound: {
                grass: "ice_wall_01",
                water: "ice_wall_01",
            },
        },
        scatter: {
            particle: "iceShard",
            count: 8,
            speed: {
                min: 6,
                max: 18,
            },
        },
        rippleCount: 4,
        shakeStr: 0.14,
        shakeDur: 0.3,
        lifetime: 1.5,
    },
    // the Cryo Grenade: a burst of frost, ice splinters flying, a slow mist
    cryo: {
        burst: {
            particle: "cryoBurst",
            scale: 1.1,
            sound: {
                grass: "cryo_blast_01",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "iceShard",
            count: 18,
            speed: {
                min: 8,
                max: 24,
            },
        },
        rippleCount: 6,
        shakeStr: 0.12,
        shakeDur: 0.3,
        lifetime: 2,
    },
    snowball: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "snowball_01",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "snowball_impact",
            count: 5,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    snowball_heavy: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "snowball_02",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "snowball_impact",
            count: 8,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    potato: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "potato_01",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "potato_impact",
            count: 5,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    potato_heavy: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "potato_02",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "potato_impact",
            count: 8,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    potato_cannonball: {
        burst: {
            particle: "explosionPotato",
            scale: 0.75,
            sound: {
                grass: "explosion_05",
                water: "explosion_02",
            },
        },
        scatter: {
            particle: "potato_impact",
            count: 8,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 10,
        shakeStr: 0.12,
        shakeDur: 0.25,
        lifetime: 1.25,
    },
    potato_smgshot: {
        burst: {
            particle: "",
            scale: 0.2,
            sound: {
                grass: "potato_01",
                water: "potato_02",
                detune: 250,
                volume: 0.5,
            },
        },
        scatter: {
            particle: "potato_smg_impact",
            count: 2,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 0.5,
    },
    potato_lmgshot: {
        burst: {
            particle: "",
            scale: 0.1,
            sound: {
                grass: "potato_01",
                water: "potato_02",
                detune: 400,
                volume: 0.5,
            },
        },
        scatter: {
            particle: "potato_smg_impact",
            count: 1,
            speed: {
                min: 5,
                max: 20,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 0.3,
    },
    bomb_iron: {
        burst: {
            particle: "explosionBomb",
            scale: 2,
            sound: {
                grass: "explosion_01",
                water: "explosion_02",
            },
        },
        blast: 9.5,
        rippleCount: 12,
        shakeStr: 0.25,
        shakeDur: 0.4,
        lifetime: 2,
    },
    coconut: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "coconut_01",
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "coconut_impact",
            count: 6,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
    tomato: {
        burst: {
            particle: "",
            scale: 0.75,
            sound: {
                grass: "tomato_01", // TODO: add sound
                water: "frag_water_01",
            },
        },
        scatter: {
            particle: "tomato_impact",
            count: 4,
            speed: {
                min: 5,
                max: 25,
            },
        },
        rippleCount: 1,
        shakeStr: 0,
        shakeDur: 0,
        lifetime: 1,
    },
};
