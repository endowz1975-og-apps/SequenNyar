#!/usr/bin/env node
"use strict";
/*
 * シーケンスベンチ(seqbench)のJSONエクスポートを読み込み、
 * FANUC/安川向けの下書きプログラムテキストを生成する。
 *
 * 生成結果はあくまで教示前の下書き。移動命令の座標(P[], P000など)は
 * 現場教示前提のプレースホルダーのまま出力される。IF/LOOP等の構文は
 * 実機の正式な構文体系と完全に一致しない場合があるため、現場での
 * 最終確認・調整を前提とする。
 *
 * 使い方: node seqbench_to_robot.js <export.json> [--program 名前] [--out 出力先.txt]
 */

const fs = require("fs");

const FANUC = "fanuc";
const YASKAWA = "yaskawa";

function loadExport(path) {
  return JSON.parse(fs.readFileSync(path, "utf-8"));
}

function buildAppLookup(data, enabledApps) {
  const lookup = {};
  const appsById = {};
  (data.apps || []).forEach((a) => (appsById[a.id] = a));
  (enabledApps || []).forEach((appId) => {
    const app = appsById[appId];
    if (!app) return;
    (app.instructions || []).forEach((ins) => (lookup[ins.label] = ins.value));
  });
  return lookup;
}

function getVendor(data, vendorId) {
  const v = (data.vendors || []).find((v) => v.id === vendorId);
  if (!v) throw new Error(`vendor '${vendorId}' not found in export`);
  return v;
}

function findProgram(data, name) {
  const programs = data.programs || [];
  if (!programs.length) throw new Error("no programs in export");
  if (!name) return programs[0];
  const p = programs.find((p) => p.programName === name);
  if (!p) throw new Error(`program '${name}' not found`);
  return p;
}

function commentPrefix(vendorId) {
  return vendorId === FANUC ? ";" : "'";
}

class Ctx {
  constructor() {
    this.lines = [];
  }
  add(text, comment, indent) {
    let line = "    ".repeat(indent || 0) + text;
    if (comment) line += `  ; ${comment}`;
    this.lines.push(line);
  }
}

function renderMove(b, vendorId, ctx, indent) {
  const p = b.params;
  const line = `${p.motionType || ""} ${p.position || ""} ${p.speed || ""}`.trim();
  ctx.add(line, p.note, indent);
}

function renderWait(b, vendorId, ctx, indent) {
  const p = b.params;
  if (vendorId === FANUC) ctx.add(`WAIT ${p.duration || ""}`, p.note, indent);
  else ctx.add(`TIMER T=${p.duration || ""}`, p.note, indent);
}

function renderHandshake(b, vendorId, ctx, indent) {
  const p = b.params;
  if (vendorId === FANUC) {
    ctx.add(`${p.outSignal || ""}=${p.outState || "ON"}`, p.note, indent);
    const lbl = `LBL_${b.id}_TMO`;
    ctx.add(
      `WAIT ${p.inSignal || ""}=${p.inState || "ON"} TIMEOUT,${lbl}`,
      `timeout ${p.timeout || ""} (要:タイムアウト処理を${lbl}に実装)`,
      indent
    );
  } else {
    ctx.add(`DOUT ${p.outSignal || ""} ${p.outState || "ON"}`, p.note, indent);
    ctx.add(`WAIT ${p.inSignal || ""}=${p.inState || "ON"} T=${p.timeout || ""}`, null, indent);
  }
}

function renderCalc(b, vendorId, ctx, indent) {
  const p = b.params;
  ctx.add(`${p.target || ""} = ${p.expression || ""}`, p.note, indent);
}

function renderLabel(b, vendorId, ctx, indent) {
  const p = b.params;
  ctx.add(`${p.name || ""}`, p.note, indent);
}

function renderJump(b, vendorId, ctx, indent, vendor) {
  const p = b.params;
  const prefix = (vendor.keywords && vendor.keywords.jumpPrefix) || "JMP ";
  ctx.add(`${prefix}${p.target || ""}`, p.note, indent);
}

function renderSubroutine(b, vendorId, ctx, indent, vendor) {
  const p = b.params;
  const prefix = (vendor.keywords && vendor.keywords.callPrefix) || "CALL ";
  ctx.add(`${prefix}${p.name || ""}`, p.note, indent);
}

function renderMultitask(b, vendorId, ctx, indent, vendor) {
  const p = b.params;
  const action = p.action || "";
  const target = p.target || "";
  if (action.indexOf("開始") > -1 || action.toLowerCase().indexOf("start") > -1) {
    const prefix = (vendor.keywords && vendor.keywords.taskPrefix) || "RUN ";
    ctx.add(`${prefix}${target}`, p.note, indent);
  } else {
    ctx.add(`STOP ${target}`, ((p.note || "") + " (要:停止命令の実機構文を確認)").trim(), indent);
  }
}

function renderSpecial(b, vendorId, ctx, indent, appLookup) {
  const p = b.params;
  const kind = p.kind || "";
  const value = appLookup[kind] !== undefined ? appLookup[kind] : kind;
  const target = p.target || "";
  const line = `${value} ${target}`.trim();
  ctx.add(line, p.note, indent);
}

function renderBranch(b, vendorId, ctx, indent, vendor, appLookup) {
  const p = b.params;
  const cond = p.condition || "";
  if (vendorId === YASKAWA) {
    ctx.add(`IF ${cond} THEN`, p.note, indent);
    renderList(b.yes, vendorId, ctx, indent + 1, vendor, appLookup);
    ctx.add("ELSE", null, indent);
    renderList(b.no, vendorId, ctx, indent + 1, vendor, appLookup);
    ctx.add("ENDIF", null, indent);
  } else {
    const yesLbl = `LBL_${b.id}_YES`;
    const endLbl = `LBL_${b.id}_END`;
    ctx.add(`IF ${cond} ,JMP ${yesLbl}`, p.note, indent);
    renderList(b.no, vendorId, ctx, indent, vendor, appLookup);
    ctx.add(`JMP ${endLbl}`, null, indent);
    ctx.add(`${yesLbl}`, null, indent);
    renderList(b.yes, vendorId, ctx, indent, vendor, appLookup);
    ctx.add(`${endLbl}`, null, indent);
  }
}

function renderLoop(b, vendorId, ctx, indent, vendor, appLookup) {
  const p = b.params;
  const topLbl = `LBL_${b.id}_LOOP`;
  ctx.add(`${topLbl}`, p.note, indent);
  renderList(b.body || [], vendorId, ctx, indent, vendor, appLookup);
  ctx.add(`JMP ${topLbl}`, `ループ条件: ${p.condition || ""} (終了条件/回数は要現地調整)`, indent);
}

function renderList(blocks, vendorId, ctx, indent, vendor, appLookup) {
  (blocks || []).forEach((b) => {
    switch (b.type) {
      case "move": return renderMove(b, vendorId, ctx, indent);
      case "wait": return renderWait(b, vendorId, ctx, indent);
      case "handshake": return renderHandshake(b, vendorId, ctx, indent);
      case "calc": return renderCalc(b, vendorId, ctx, indent);
      case "label": return renderLabel(b, vendorId, ctx, indent);
      case "jump": return renderJump(b, vendorId, ctx, indent, vendor);
      case "subroutine": return renderSubroutine(b, vendorId, ctx, indent, vendor);
      case "multitask": return renderMultitask(b, vendorId, ctx, indent, vendor);
      case "special": return renderSpecial(b, vendorId, ctx, indent, appLookup);
      case "branch": return renderBranch(b, vendorId, ctx, indent, vendor, appLookup);
      case "loop": return renderLoop(b, vendorId, ctx, indent, vendor, appLookup);
      default: return ctx.add(`; 未対応ブロック種別: ${b.type}`, null, indent);
    }
  });
}

function generateProgramText(data, program) {
  const vendorId = program.vendor;
  const vendor = getVendor(data, vendorId);
  const appLookup = buildAppLookup(data, program.enabledApps);
  const ctx = new Ctx();
  const cp = commentPrefix(vendorId);
  ctx.add(`${cp} Program: ${program.programName}  (vendor: ${vendor.name})`);
  ctx.add(`${cp} ※移動命令の座標(P[], P000等)は現場教示前提の下書きです`);
  renderList(program.root, vendorId, ctx, 0, vendor, appLookup);
  return ctx.lines.join("\n");
}

function main() {
  const args = process.argv.slice(2);
  if (!args.length) {
    console.error("使い方: node seqbench_to_robot.js <export.json> [--program 名前] [--out 出力先.txt]");
    process.exit(1);
  }
  const jsonPath = args[0];
  let programName = null;
  let outPath = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--program") programName = args[++i];
    else if (args[i] === "--out") outPath = args[++i];
  }
  const data = loadExport(jsonPath);
  const program = findProgram(data, programName);
  const text = generateProgramText(data, program);
  if (outPath) {
    fs.writeFileSync(outPath, text + "\n", "utf-8");
    console.log(`wrote ${outPath}`);
  } else {
    console.log(text);
  }
}

main();
