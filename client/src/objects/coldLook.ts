import * as PIXI from "pixi.js-legacy";
import { FrostConfig } from "../../../shared/utils/frost.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { lights } from "../daylight.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { getIce } from "./frostArt.ts";
import { BLOCK, RIME } from "./frostSheet.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Player, PlayerBarn } from "./player.ts";

//
// How cold somebody is, for everyone to see (the rules: server/src/game/cold.ts).
// Frost grows over their back from its rim, and when they freeze solid a block of
// ice shoots up around them, trembles, and bursts.
//

/** the block grows in this long, and past its size at first */
const GROW = 0.26;
const Z_BLOCK = 23;

interface Look {
    /** on the screen in the last frame too: what changes now has just happened */
    seen: boolean;
    /** 0 to 1, following what the server says */
    chill: number;
    solid: boolean;
    seq: number;
    /** since they froze */
    time: number;
    flakes: number;
    breath: number;
    block: PIXI.Sprite | null;
    /** a white flash over the block when it has just grown */
    flash: PIXI.Sprite | null;
}

export class ColdLooks {
    private looks = new Map<number, Look>();

    m_free() {
        for (const look of this.looks.values()) this.melt(look);
        this.looks.clear();
    }

    private melt(look: Look) {
        look.block?.destroy();
        look.flash?.destroy();
        look.block = look.flash = null;
    }

    m_update(
        dt: number,
        playerBarn: PlayerBarn,
        camera: Camera,
        renderer: Renderer,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        for (const player of playerBarn.playerPool.m_getPool()) {
            const { m_chill, m_inIce, m_iceSeq } = player.m_netData;
            let look = this.looks.get(player.__id);
            if (!player.active) {
                if (look) {
                    this.melt(look);
                    this.looks.delete(player.__id);
                }
                continue;
            }
            if (!look) {
                look = {
                    seen: false,
                    chill: m_chill / FrostConfig.levels,
                    solid: false,
                    seq: m_iceSeq,
                    time: GROW,
                    flakes: 0,
                    breath: util.random(0, 1),
                    block: null,
                    flash: null,
                };
                this.looks.set(player.__id, look);
            }
            const target = m_inIce ? 1 : m_chill / FrostConfig.levels;
            look.chill = Math.abs(target - look.chill) < 0.01
                ? target
                : math.lerp(math.min(1, dt * 7), look.chill, target);
            this.showRime(player, look.chill);

            const again = m_inIce && look.solid && look.seq !== m_iceSeq;
            if (m_inIce && (!look.solid || again)) {
                look.time = look.seen ? 0 : GROW;
                if (look.seen) this.freeze(player, particleBarn, audioManager);
            } else if (!m_inIce && look.solid && look.seen) {
                this.burst(player, particleBarn, audioManager);
            }
            look.solid = m_inIce;
            look.seq = m_iceSeq;
            look.seen = true;
            look.time += dt;
            this.showBlock(player, look, camera, renderer);
            if (look.chill > 0.2 && !m_inIce && !player.m_netData.m_dead && !perfMode.enabled) {
                this.shiver(dt, player, look, particleBarn);
            }
        }
    }

    /** frost over their back and their helmet */
    private showRime(player: Player, chill: number) {
        const sprite = player.rimeSprite;
        player.person.chill = chill;
        const stages = chill > 0.03 && !player.person.shown ? getIce("RIME") : null;
        sprite.visible = !!stages;
        if (!stages) return;
        const at = math.clamp(chill, 0, 1) * stages.length;
        const stage = Math.min(stages.length - 1, Math.floor(at));
        sprite.texture = stages[stage];
        const scale = (RIME.units * 16) / RIME.size;
        sprite.scale.set(scale, scale);
        sprite.alpha = math.clamp(0.45 + (at - stage) * 0.8, 0, 1);
    }

    private showBlock(player: Player, look: Look, camera: Camera, renderer: Renderer) {
        const blocks = look.solid ? getIce("BLOCK") : null;
        if (!blocks) {
            if (look.block) look.block.visible = false;
            if (look.flash) look.flash.visible = false;
            return;
        }
        if (!look.block || !look.flash) {
            look.block = new PIXI.Sprite();
            look.flash = PIXI.Sprite.from("part-glow-01.img");
            for (const s of [look.block, look.flash]) s.anchor.set(0.5, 0.5);
        }
        const { block, flash } = look;
        // out of the ground, a little too far, and back
        const g = math.clamp(look.time / GROW, 0, 1);
        const back = 1 + 2.4 * (g - 1) ** 3 + 1.4 * (g - 1) ** 2;
        let size = math.lerp(g, 0.3, 1) * back;
        // before it breaks it trembles, more and more
        const loose = math.remap(look.time, FrostConfig.solid * 0.62, FrostConfig.solid, 0, 1);
        const shake = 0.09 * loose * loose;
        size *= 1 + util.random(-0.2, 0.2) * shake;
        const at = camera.m_pointToScreen(
            v2.add(player.m_visualPos, v2.create(util.random(-1, 1) * shake, util.random(-1, 1) * shake)),
        );
        block.texture = blocks[(player.__id + look.seq) % blocks.length];
        block.position.set(at.x, at.y);
        const scale = camera.m_scaleToScreen(BLOCK.units * size * (player.m_bodyRad || 1)) / BLOCK.size;
        block.scale.set(scale, scale);
        block.visible = true;
        // (over the breath that froze them, or one couldn't see that it did)
        renderer.addPIXIObj(block, player.renderLayer, Z_BLOCK, player.renderZIdx);

        flash.visible = look.time < 0.22;
        if (flash.visible) {
            const wide = camera.m_scaleToScreen(6.5 + look.time * 9) / flash.texture.width;
            flash.position.set(at.x, at.y);
            flash.scale.set(wide, wide);
            flash.alpha = 0.9 * (1 - look.time / 0.22);
            renderer.addPIXIObj(flash, player.renderLayer, Z_BLOCK, player.renderZIdx + 1);
        }
    }

    private freeze(player: Player, particleBarn: ParticleBarn, audioManager: AudioManager) {
        const { m_visualPos: pos, renderLayer: layer } = player;
        audioManager.playSound("freeze_solid_01", {
            channel: "sfx",
            soundPos: pos,
            layer: player.layer,
            rangeMult: 1.3,
            filter: "muffled",
        });
        lights.flash(pos, player.layer, 9, 0xa8ecff, 0.9, 0.25);
        const count = perfMode.enabled ? 4 : 12;
        for (let i = 0; i < count; i++) {
            const out = v2.rotate(v2.create(1, 0), (i / count) * Math.PI * 2 + util.random(-0.2, 0.2));
            particleBarn.addParticle(
                "frostMist",
                layer,
                v2.add(pos, v2.mul(out, 1.3)),
                v2.mul(out, util.random(5, 9)),
                util.random(0.8, 1.2),
            );
        }
        if (!perfMode.enabled) particleBarn.addParticle("frostRing", layer, pos, v2.create(0, 0), 1, 0);
    }

    private burst(player: Player, particleBarn: ParticleBarn, audioManager: AudioManager) {
        const { m_visualPos: pos, renderLayer: layer } = player;
        audioManager.playSound(util.randomItem(["ice_shatter_01", "ice_shatter_02"]), {
            channel: "sfx",
            soundPos: pos,
            layer: player.layer,
            rangeMult: 1.3,
            filter: "muffled",
        });
        const count = perfMode.enabled ? 6 : 20;
        for (let i = 0; i < count; i++) {
            const out = v2.rotate(v2.create(1, 0), (i / count) * Math.PI * 2 + util.random(-0.25, 0.25));
            const fast = util.random(7, 20);
            particleBarn.addParticle(
                i % 3 === 0 ? "iceSplinter" : "iceShard",
                layer,
                v2.add(pos, v2.mul(out, util.random(0.9, 1.8))),
                v2.mul(out, fast),
            );
            if (i % 2 === 0) {
                particleBarn.addParticle(
                    "frostMist",
                    layer,
                    v2.add(pos, v2.mul(out, 0.8)),
                    v2.mul(out, util.random(3, 7)),
                    util.random(0.7, 1.1),
                );
            }
        }
    }

    /** crystals fall off them, and one sees their breath */
    private shiver(dt: number, player: Player, look: Look, particleBarn: ParticleBarn) {
        look.flakes -= dt * look.chill * 9;
        if (look.flakes <= 0) {
            look.flakes = 1;
            const out = v2.randomUnit(util.random(0.5, 1.05));
            particleBarn.addParticle(
                "frostFlake",
                player.renderLayer,
                v2.add(player.m_visualPos, out),
                v2.mul(out, util.random(0.6, 1.8)),
            );
        }
        look.breath -= dt;
        if (look.breath <= 0) {
            look.breath = util.random(0.7, 1.1);
            const dir = player.m_visualDir;
            particleBarn.addParticle(
                "coldBreath",
                player.renderLayer,
                v2.add(player.m_visualPos, v2.mul(dir, 1.15)),
                v2.mul(dir, util.random(1.6, 2.4)),
            );
        }
    }
}
