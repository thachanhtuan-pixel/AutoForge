import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadAutoForgeEngine() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inlineScript = scriptMatches.find((m) => m[1].includes('__AUTOFORGE_EXPORT__'))?.[1];
  assert.ok(inlineScript, 'Inline AutoForge engine script must exist in index.html');

  // Stop execution right after window.__AUTOFORGE_EXPORT__ is populated (before DOM/Renderer setup)
  const cutMarker = '// SECTION 6: PROCEDURAL VECTOR CANVAS 2D RENDERER';
  const cutIdx = inlineScript.indexOf(cutMarker);
  assert.ok(cutIdx > 0, 'Section 6 marker must exist');
  const pureLogicSource = inlineScript.slice(0, cutIdx) + '\n})();';

  const sandbox: Record<string, unknown> = {
    window: {},
    document: { addEventListener() {} },
    performance: { now: () => 0 },
    Math,
    Uint8Array,
    Array,
    Object,
    Set,
    Number,
    String
  };
  (sandbox.window as Record<string, unknown>).window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(pureLogicSource, sandbox);

  const exported = (sandbox.window as Record<string, unknown>).__AUTOFORGE_EXPORT__ as Record<string, any>;
  assert.ok(exported, '__AUTOFORGE_EXPORT__ must be defined');
  return exported;
}

const AF = loadAutoForgeEngine();

test('Data specification: exact 27 machines, 4 conveyors, 27 items, costs & sell prices', () => {
  assert.equal(Object.keys(AF.CONVEYORS).length, 4);
  assert.equal(Object.keys(AF.MACHINES).length, 27);
  assert.equal(Object.keys(AF.ITEMS).length, 27);

  // Spot check key machines across all 6 stages
  assert.equal(AF.CONVEYORS.straight_conveyor.cost, 10);
  assert.equal(AF.CONVEYORS.corner_conveyor.cost, 10);
  assert.equal(AF.CONVEYORS.corner_conveyor_left.cost, 10);
  assert.equal(AF.CONVEYORS.open_conveyor.cost, 15);

  assert.equal(AF.MACHINES.iron_miner.cost, 100);
  assert.equal(AF.ITEMS.iron_ore.sellPrice, 5);
  assert.equal(AF.MACHINES.steel_foundry.cost, 350);
  assert.deepEqual({ ...AF.MACHINES.steel_foundry.inputs }, { iron_ore: 2, quartz: 1 });
  assert.equal(AF.ITEMS.steel_ingot.sellPrice, 25);

  assert.equal(AF.MACHINES.polymer_plant.ports.filter((p: any) => p.type === 'in').length, 3);
  assert.equal(AF.MACHINES.microchip_fab.baseW, 3);
  assert.equal(AF.MACHINES.microchip_fab.baseH, 2);
  assert.equal(AF.MACHINES.microchip_fab.cost, 1500);
  assert.equal(AF.ITEMS.ecu_microchip.sellPrice, 160);

  assert.equal(AF.MACHINES.engine_builder.ports.filter((p: any) => p.type === 'in').length, 3);
  assert.equal(AF.MACHINES.powertrain_integrator.baseW, 3);
  assert.equal(AF.MACHINES.powertrain_integrator.baseH, 3);
  assert.equal(AF.MACHINES.powertrain_integrator.cost, 6000);
  assert.equal(AF.ITEMS.drivetrain_base.sellPrice, 2500);

  assert.equal(AF.MACHINES.car_assembly_plant.baseW, 4);
  assert.equal(AF.MACHINES.car_assembly_plant.baseH, 4);
  assert.equal(AF.MACHINES.car_assembly_plant.cost, 15000);
  assert.equal(AF.ITEMS.complete_car.sellPrice, 8000);
});

test('Geometric-center rotation keeps 3x2 / 2x3 centered on cursor and transforms ports cleanly', () => {
  const def = AF.MACHINES.chassis_welder; // 3x2
  const r0 = AF.getOriginFromHover(50, 50, def.baseW, def.baseH, 0);
  assert.deepEqual({ ...r0 }, { originX: 49, originY: 49, w: 3, h: 2 });

  const r1 = AF.getOriginFromHover(50, 50, def.baseW, def.baseH, 1);
  assert.deepEqual({ ...r1 }, { originX: 49, originY: 49, w: 2, h: 3 });

  // Verify 2x1 Copper Refinery ports across all 4 rotations
  const ref = AF.MACHINES.copper_refinery; // 2x1: in(0,0,dir:3), out(1,0,dir:1)
  const p0 = AF.getTransformedPorts(ref, 10, 10, 0);
  assert.equal(p0[0].worldX, 10);
  assert.equal(p0[0].worldDir, 3);
  assert.equal(p0[0].extX, 9);
  assert.equal(p0[1].worldX, 11);
  assert.equal(p0[1].worldDir, 1);
  assert.equal(p0[1].extX, 12);

  const p1 = AF.getTransformedPorts(ref, 10, 10, 1);
  assert.equal(p1[0].worldX, 10);
  assert.equal(p1[0].worldY, 10);
  assert.equal(p1[0].worldDir, 0); // UP
  assert.equal(p1[0].extY, 9);
  assert.equal(p1[1].worldX, 10);
  assert.equal(p1[1].worldY, 11);
  assert.equal(p1[1].worldDir, 2); // DOWN
  assert.equal(p1[1].extY, 12);
});

test('Open Conveyor ban at machine inputs (both placement orders blocked)', () => {
  const eng = AF.createFactoryEngine();
  eng.money = 10000;

  // Place Copper Refinery (2x1) at hover(20, 20), rot=0 -> origin(19, 20), input at (19,20) ext(18,20) facing LEFT(3)
  const mRes = eng.placeStructure('copper_refinery', 20, 20, 0);
  assert.equal(mRes.ok, true);

  // Trying to place Open Conveyor at (18, 20) facing RIGHT(1) directly into input MUST fail!
  const openRes = eng.placeStructure('open_conveyor', 18, 20, 1);
  assert.equal(openRes.ok, false);
  assert.equal(openRes.reason, 'open_conveyor_ban');

  // Straight Conveyor at (18, 20) facing RIGHT(1) MUST succeed!
  const straightRes = eng.placeStructure('straight_conveyor', 18, 20, 1);
  assert.equal(straightRes.ok, true);

  // Reverse order: place Open Conveyor first at (30, 30) facing RIGHT(1)
  assert.equal(eng.placeStructure('open_conveyor', 30, 30, 1).ok, true);
  // Now try placing Copper Refinery so its input ext tile is (30, 30): originX=31 -> hoverX=32
  const mRes2 = eng.placeStructure('copper_refinery', 32, 30, 0);
  assert.equal(mRes2.ok, false);
  assert.equal(mRes2.reason, 'open_conveyor_ban');
});

test('Open Conveyor strict clockwise round-robin merge arbitration', () => {
  const eng = AF.createFactoryEngine();
  eng.money = 10000;

  // Open conveyor at (20,20) facing RIGHT (dir=1)
  // Clockwise incoming sides for dir=1 are:
  //   slot 0: dir+1=2 (SOUTH, tile 20,21 pointing UP=0)
  //   slot 1: dir+2=3 (WEST,  tile 19,20 pointing RIGHT=1)
  //   slot 2: dir+3=0 (NORTH, tile 20,19 pointing DOWN=2)
  assert.equal(eng.placeStructure('open_conveyor', 20, 20, 1).ok, true);
  assert.equal(eng.placeStructure('straight_conveyor', 21, 20, 1).ok, true); // output sink belt
  assert.equal(eng.placeStructure('straight_conveyor', 20, 21, 0).ok, true); // South feeder
  assert.equal(eng.placeStructure('straight_conveyor', 19, 20, 1).ok, true); // West feeder
  assert.equal(eng.placeStructure('straight_conveyor', 20, 19, 2).ok, true); // North feeder

  const openTile = eng.tileRef[20 * 101 + 20];
  const southTile = eng.tileRef[21 * 101 + 20];
  const westTile = eng.tileRef[20 * 101 + 19];
  const northTile = eng.tileRef[19 * 101 + 20];
  const sinkTile = eng.tileRef[20 * 101 + 21];

  const receivedOrder: string[] = [];
  for (let tick = 0; tick < 6; tick++) {
    // Keep all 3 feeders loaded simultaneously and clear sink before tick
    sinkTile.item = null;
    if (!southTile.item) southTile.item = { id: 100 + tick, itemType: 'iron_ore', fromX: 20, fromY: 21, movedThisTick: false };
    if (!westTile.item) westTile.item = { id: 200 + tick, itemType: 'copper_ore', fromX: 19, fromY: 20, movedThisTick: false };
    if (!northTile.item) northTile.item = { id: 300 + tick, itemType: 'quartz', fromX: 20, fromY: 19, movedThisTick: false };

    eng.stepTick(tick * 0.5);
    if (openTile.item) {
      receivedOrder.push(openTile.item.itemType);
    }
  }

  // Must strictly alternate South(iron) -> West(copper) -> North(quartz) -> South -> West -> North!
  assert.deepEqual(receivedOrder, [
    'iron_ore', 'copper_ore', 'quartz',
    'iron_ore', 'copper_ore', 'quartz'
  ]);
});

test('Anti-gap lockstep movement & 1-item-per-tile rule', () => {
  const eng = AF.createFactoryEngine();
  eng.money = 10000;

  // Build 5-tile straight line (10,10) -> (14,10) facing RIGHT(1)
  for (let x = 10; x <= 14; x++) {
    assert.equal(eng.placeStructure('straight_conveyor', x, 10, 1).ok, true);
  }
  // Load first 3 tiles bumper-to-bumper: 10, 11, 12
  for (let x = 10; x <= 12; x++) {
    eng.tileRef[10 * 101 + x].item = { id: x, itemType: 'iron_ore', fromX: x, fromY: 10, movedThisTick: false };
  }

  eng.stepTick(0.5);

  // All 3 items must shift +1 in lockstep to 11, 12, 13 with ZERO gaps and ZERO double-moves!
  assert.equal(eng.tileRef[10 * 101 + 10].item, null);
  assert.equal(eng.tileRef[10 * 101 + 11].item?.id, 10);
  assert.equal(eng.tileRef[10 * 101 + 12].item?.id, 11);
  assert.equal(eng.tileRef[10 * 101 + 13].item?.id, 12);
  assert.equal(eng.tileRef[10 * 101 + 14].item, null);
});

test('Wrong-input jam, Demolish 90% refund, and end-to-end Selling Zone cash payout', () => {
  let jamCount = 0;
  const eng = AF.createFactoryEngine({ onJam: () => { jamCount++; } });
  eng.money = 5000;

  // Place Copper Refinery (2x1) at hover(20,20) -> origin(19,20), input at (19,20) ext(18,20)
  assert.equal(eng.placeStructure('copper_refinery', 20, 20, 0).ok, true);
  assert.equal(eng.placeStructure('straight_conveyor', 18, 20, 1).ok, true);

  // Feed WRONG item (iron_ore) into Copper Refinery
  const feedBelt = eng.tileRef[20 * 101 + 18];
  feedBelt.item = { id: 99, itemType: 'iron_ore', fromX: 18, fromY: 20, movedThisTick: false };
  eng.stepTick(0.5);
  assert.equal(feedBelt.isJammed, true);
  assert.equal(feedBelt.jamReason, 'wrong');
  assert.equal(jamCount, 1);

  // Next tick should NOT re-fire jam SFX (no spam)
  eng.stepTick(1.0);
  assert.equal(jamCount, 1);

  // Demolish jammed belt -> 90% of $10 = $9 refund
  const moneyBeforeDemolish = eng.money;
  const dRes = eng.demolishAt(18, 20);
  assert.equal(dRes.ok, true);
  assert.equal(dRes.refund, 9);
  assert.equal(eng.money, moneyBeforeDemolish + 9);

  // Place Iron Miner directly next to Selling Zone (Selling Zone is 49..51, 49..51)
  // Iron Miner is 1x2 with output at lx:0, ly:0, dir:1 (RIGHT).
  // Place at hover(47, 50) -> origin(47, 49), output cell(47,49) ext(48,49), belt at (48,49) facing RIGHT(1) -> sells into (49,49)!
  assert.equal(eng.placeStructure('iron_miner', 47, 50, 0).ok, true);
  assert.equal(eng.placeStructure('straight_conveyor', 48, 49, 1).ok, true);
  const cashBeforeRun = eng.money;
  for (let i = 1; i <= 10; i++) {
    eng.stepTick(i * 0.5);
  }
  assert.ok(eng.totalSoldCount >= 2, 'Iron Miner should mine and sell multiple Iron Ores');
  assert.equal(eng.money, cashBeforeRun + eng.totalSoldCount * 5);
  assert.ok(eng.getIncomePerSec(5.0) > 0, 'Rolling 5-second income should be positive');
});

test('All 6 languages have complete translation keys for every UI string, machine, and item', () => {
  const langs = ['en', 'fr', 'es', 'pt', 'zh', 'vi'];
  const enKeys = Object.keys(AF.TRANSLATIONS.en);
  assert.ok(enKeys.length >= 90);

  for (const lang of langs) {
    assert.ok(AF.TRANSLATIONS[lang], `Language ${lang} must exist`);
    for (const k of enKeys) {
      assert.ok(
        typeof AF.TRANSLATIONS[lang][k] === 'string' && AF.TRANSLATIONS[lang][k].length > 0,
        `Missing translation key "${k}" in language "${lang}"`
      );
    }
  }
  // Ensure every buildable and item has a localized name key
  for (const id of Object.keys(AF.CATALOG)) {
    assert.ok(AF.TRANSLATIONS.en['name_' + id], `Missing name_${id}`);
  }
  for (const id of Object.keys(AF.ITEMS)) {
    assert.ok(AF.TRANSLATIONS.en['item_' + id], `Missing item_${id}`);
  }
});

test('Left Corner Conveyor defaults to CCW and routes items from bottom to left cleanly', () => {
  const eng = AF.createFactoryEngine();
  eng.money = 1000;

  // Feeder straight belt at (20, 21) facing UP (0) -> feeds into (20, 20) from SOUTH side (2)
  assert.equal(eng.placeStructure('straight_conveyor', 20, 21, 0).ok, true);
  // Left Corner Conveyor at (20, 20) exiting LEFT (3) with default CCW turn -> entry side is (3+3)&3 = 2 (SOUTH)
  const lcRes = eng.placeStructure('corner_conveyor_left', 20, 20, 3);
  assert.equal(lcRes.ok, true);
  assert.equal(lcRes.entity.turn, 'CCW');
  // Exit straight belt at (19, 20) facing LEFT (3)
  assert.equal(eng.placeStructure('straight_conveyor', 19, 20, 3).ok, true);

  const feeder = eng.tileRef[21 * 101 + 20];
  const corner = eng.tileRef[20 * 101 + 20];
  const exitBelt = eng.tileRef[20 * 101 + 19];

  feeder.item = { id: 77, itemType: 'iron_ore', fromX: 20, fromY: 21, movedThisTick: false };
  eng.stepTick(0.5);
  assert.equal(corner.item?.id, 77, 'Item should enter left corner conveyor from bottom');

  eng.stepTick(1.0);
  assert.equal(exitBelt.item?.id, 77, 'Item should exit left corner conveyor to the left');
});
