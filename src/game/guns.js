// running 五把武器程序化低多边形枪模（Three.js 基础几何体拼接，无外部模型文件）
// 美术方向：蜜桃黄昏 B2 —— 纯白机身 + 主橙强调 + 粉辅助 + 深蓝握持件，圆润现代。
//
// 坐标约定（第一人称 viewmodel）：
//   枪口朝 -Z，Y 向上，X 向右；原点在握把/机匣中心附近。
//   每把返回 { id, group, muzzle, adsOffset, hideOnAds }
//   - muzzle: Object3D，枪口位置标记（曳光/枪口火光从这里出，getWorldPosition 取世界坐标）
//   - adsOffset: 机瞄时 group 应移动到的局部位置（相对腰射位）
//   - hideOnAds: 狙击开镜=true（隐藏枪模，只留镜圈 UI），其余=false（下移/居中机瞄）
//
// 接入示例：
//   import { createAllGuns, setGunAiming } from './guns.js';
//   const guns = createAllGuns();            // { knife, pistol, rifle, shotgun, sniper }
//   camera.add(guns.rifle.group);
//   guns.rifle.group.position.set(0.22, -0.2, -0.45);   // 腰射位（按现有手感微调）
//   // 每帧：setGunAiming(guns.rifle, aiming, dt);  // 平滑过渡到机瞄位/开镜隐藏
//   // 开火：guns.rifle.muzzle.getWorldPosition(v);  // 曳光起点
//
// 注意：group 已设 frustumCulled=false 避免贴近相机时被裁剪；
//       材质按画质第一层 PBR 角色分工（见 mat()），颜色不变，适配压暗护眼版亮度。

import * as THREE from 'three';

export const GUN_COLORS = {
  white: 0xffffff,   // 纯白机身
  cream: 0xfff6ee,   // 奶油白护木
  orange: 0xff6b2c,  // 主橙
  orangeDark: 0xe85418,
  orangeLight: 0xffa658,
  pink: 0xff5c8a,    // 粉辅助（只做小面积点缀）
  navy: 0x2b2d42,    // 深蓝握把/弹匣
  grey: 0x78748c,    // 枪管灰
  glass: 0x8cdcff,   // 瞄镜镜片
};

const matCache = new Map();
// Graphics layer-1 PBR roles (spec §3.3): white body gets highlight
// rolloff, navy grip stays matte rubber, grey metal is the main
// environment-reflection beneficiary. Colors unchanged.
function mat(color, rough = 0.55) {
  const key = color + '/' + rough;
  if (!matCache.has(key)) {
    const role =
      color === GUN_COLORS.grey ? { roughness: 0.35, metalness: 0.9, envMapIntensity: 1.1 } :
      color === GUN_COLORS.navy ? { roughness: 0.8, metalness: 0, envMapIntensity: 0.35 } :
      color === GUN_COLORS.glass ? { roughness: 0.08, metalness: 0, envMapIntensity: 1.2 } :
      color === GUN_COLORS.orange || color === GUN_COLORS.pink ||
      color === GUN_COLORS.orangeDark || color === GUN_COLORS.orangeLight
        ? { roughness: 0.4, metalness: 0.1, envMapIntensity: 0.6 } :
        { roughness: Math.min(rough, 0.45), metalness: 0.05, envMapIntensity: 0.7 };
    matCache.set(key, new THREE.MeshStandardMaterial({ color, ...role }));
  }
  return matCache.get(key);
}

/** 圆角感盒子：Box + 略放大边距靠材质柔和；尺寸 w(x) h(y) d(z)，位置 x,y,z */
function box(parent, w, h, d, x, y, z, color, rz = 0, rx = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.rotation.z = rz; m.rotation.x = rx;
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** 沿 Z 轴的圆柱（枪管/瞄镜）：r 半径，len 长度，中心 x,y,z */
function cylZ(parent, r, len, x, y, z, color, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat(color, 0.4));
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** 沿 Y 轴的圆柱（握把/脚架腿可再旋转） */
function cylY(parent, r, len, x, y, z, color, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat(color));
  m.position.set(x, y, z);
  m.rotation.z = rz;
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

function ball(parent, r, x, y, z, color) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat(color, 0.45));
  m.position.set(x, y, z);
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** 沿 X 轴小圆柱（螺丝/销钉，贴在机匣侧面） */
function screw(parent, x, y, z, r = 0.006) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.006, 10), mat(C.grey, 0.35));
  m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** 顶部导轨刻度：一排小横条 */
function rail(parent, y, z0, z1, n, w = 0.034) {
  for (let i = 0; i < n; i++) {
    const z = z0 + (z1 - z0) * (n === 1 ? 0 : i / (n - 1));
    box(parent, w, 0.008, 0.01, 0, y, z, C.navy);
  }
}

/** 握把防滑纹：斜细条（rx 为握把后倾角） */
function gripRibs(parent, y0, z0, n, rx, w = 0.046) {
  for (let i = 0; i < n; i++) {
    box(parent, w, 0.007, 0.012, 0, y0 - i * 0.026, z0 + i * 0.006, C.grey, 0, rx);
  }
}

/** 弹匣横筋 */
function magRibs(parent, y0, z0, n, rx, w = 0.044) {
  for (let i = 0; i < n; i++) {
    box(parent, w, 0.008, 0.05, 0, y0 - i * 0.032, z0 - i * 0.008, C.grey, 0, rx);
  }
}

/** 扳机护圈 + 扳机（细条拼） */
function trigger(parent, y, z) {
  box(parent, 0.012, 0.008, 0.09, 0, y - 0.045, z, C.navy);
  box(parent, 0.012, 0.05, 0.008, 0, y - 0.022, z - 0.045, C.navy);
  box(parent, 0.01, 0.04, 0.01, 0, y - 0.02, z + 0.012, C.orangeDark, 0, 0.25);
}

/** 抛壳窗 + 枪机（右侧面） */
function ejectionPort(parent, y, z, len = 0.1) {
  box(parent, 0.006, 0.032, len, 0.027, y, z, C.navy);
  box(parent, 0.004, 0.02, len * 0.55, 0.031, y, z + 0.01, C.grey);
}

function finish(id, group, muzzleZ, muzzleY, adsOffset, hideOnAds) {
  const muzzle = new THREE.Object3D();
  muzzle.name = id + '_muzzle';
  muzzle.position.set(0, muzzleY, muzzleZ);
  group.add(muzzle);
  group.name = 'gun_' + id;
  return { id, group, muzzle, adsOffset: new THREE.Vector3(...adsOffset), hideOnAds };
}

const C = GUN_COLORS;

/** 匕首：轻快。白刃 + 橙刃线 + 深蓝握柄粉缠绳，尾环。切出移速+ 的视觉符号。 */
export function createKnife() {
  const g = new THREE.Group();
  // 刀身：扁盒 + 锥尖，略上扬
  box(g, 0.012, 0.055, 0.34, 0, 0.01, -0.2, C.white);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.11, 4), mat(C.white, 0.35));
  tip.rotation.x = -Math.PI / 2; tip.rotation.y = Math.PI / 4;
  tip.scale.x = 0.25; tip.position.set(0, 0.012, -0.425); tip.frustumCulled = false;
  g.add(tip);
  box(g, 0.014, 0.008, 0.36, 0, -0.016, -0.21, C.orange);          // 橙色刃线
  box(g, 0.014, 0.006, 0.26, 0, 0.012, -0.18, C.grey);              // 血槽
  box(g, 0.013, 0.003, 0.26, 0, 0.017, -0.18, C.cream);             // 血槽高光边
  for (let i = 0; i < 5; i++) box(g, 0.014, 0.01, 0.012, 0, -0.02, -0.07 - i * 0.026, C.grey, 0, 0.5); // 锯齿段
  box(g, 0.05, 0.09, 0.025, 0, 0, -0.02, C.orange);                 // 护手
  box(g, 0.056, 0.07, 0.012, 0, 0, -0.008, C.orangeLight);          // 护手内层
  screw(g, 0.028, 0, -0.02, 0.007);
  cylZ(g, 0.021, 0.13, 0, 0, 0.06, C.navy);                         // 握柄
  for (let i = 0; i < 5; i++) cylZ(g, 0.0235, 0.011, 0, 0, 0.012 + i * 0.024, C.pink); // 粉缠绳五道
  ball(g, 0.013, 0.016, -0.016, 0.118, C.pink);                     // 缠绳结
  cylZ(g, 0.024, 0.014, 0, 0, 0.128, C.orange);                     // 尾盖
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 18), mat(C.orange));
  ring.position.set(0, -0.01, 0.145); ring.frustumCulled = false; g.add(ring); // 尾环
  g.rotation.x = 0.12;
  return finish('knife', g, -0.48, 0.01, [0, -0.02, 0.04], false);
}

/** 手枪：均衡快拔。白套筒 + 橙枪口套/尾部 + 粉猫爪徽记位。 */
export function createPistol() {
  const g = new THREE.Group();
  box(g, 0.045, 0.065, 0.3, 0, 0.045, -0.05, C.white);              // 套筒
  box(g, 0.05, 0.055, 0.07, 0, 0.04, -0.225, C.orange);             // 枪口套
  box(g, 0.047, 0.06, 0.06, 0, 0.045, 0.115, C.orangeLight);        // 套筒尾
  box(g, 0.012, 0.03, 0.012, 0, 0.092, -0.21, C.navy);             // 准星
  ball(g, 0.005, 0, 0.104, -0.21, C.pink);                          // 光纤点
  box(g, 0.012, 0.026, 0.014, -0.016, 0.088, 0.1, C.navy);         // 照门左
  box(g, 0.012, 0.026, 0.014, 0.016, 0.088, 0.1, C.navy);          // 照门右
  for (let i = 0; i < 6; i++) box(g, 0.048, 0.04, 0.007, 0, 0.045, -0.16 + i * 0.016, C.grey); // 前防滑纹
  for (let i = 0; i < 5; i++) box(g, 0.048, 0.04, 0.007, 0, 0.045, 0.07 + i * 0.014, C.orangeDark); // 后防滑纹
  ejectionPort(g, 0.05, -0.01, 0.11);                               // 抛壳窗+枪机
  box(g, 0.03, 0.028, 0.02, 0, 0.055, 0.155, C.navy, 0, -0.3);      // 击锤
  rail(g, 0.082, -0.18, 0.06, 9, 0.03);                             // 顶部导轨刻度
  for (let i = 0; i < 3; i++) cylY(g, 0.007, 0.056, 0, 0.045, -0.245 + i * 0.02, C.navy); // 枪口套开孔
  box(g, 0.04, 0.035, 0.22, 0, 0.0, -0.02, C.cream);               // 下机匣
  box(g, 0.044, 0.012, 0.1, 0, -0.02, -0.09, C.orangeLight);        // 下挂导轨
  trigger(g, -0.01, -0.03);                                         // 扳机护圈+扳机
  box(g, 0.008, 0.014, 0.04, 0.024, 0.005, 0.03, C.orangeDark);     // 保险拨杆
  screw(g, 0.024, 0.0, 0.09); screw(g, -0.024, 0.0, -0.06);
  const grip = box(g, 0.042, 0.16, 0.065, 0, -0.085, 0.075, C.navy, 0, 0.22); // 握把后倾
  gripRibs(g, -0.045, 0.062, 4, 0.22);
  box(g, 0.046, 0.025, 0.075, 0, -0.168, 0.093, C.orange, 0, 0.22); // 弹匣底
  box(g, 0.048, 0.007, 0.077, 0, -0.158, 0.09, C.orangeDark, 0, 0.22);
  ball(g, 0.015, 0.023, -0.078, 0.072, C.pink);                     // 猫爪掌垫(右侧)
  for (let i = 0; i < 4; i++) ball(g, 0.006, 0.023, -0.058, 0.05 + i * 0.014, C.pink); // 猫爪四趾
  return finish('pistol', g, -0.27, 0.04, [0, -0.055, 0.02], false);
}

/** 步枪：最稳主力。白机匣 + 奶油护木橙散热孔 + 橙枪托/制退器。 */
export function createRifle() {
  const g = new THREE.Group();
  box(g, 0.05, 0.1, 0.26, 0, 0.01, 0.02, C.white);                 // 机匣
  box(g, 0.055, 0.05, 0.12, 0, 0.0, 0.06, C.orangeLight);           // 饰板
  box(g, 0.03, 0.035, 0.16, 0, 0.085, 0.0, C.navy);                // 提把导轨
  rail(g, 0.106, -0.07, 0.07, 9);
  box(g, 0.01, 0.03, 0.012, 0, 0.1, -0.1, C.navy);                  // 前准星
  ball(g, 0.005, 0, 0.112, -0.1, C.pink);
  box(g, 0.01, 0.028, 0.012, -0.014, 0.098, 0.09, C.navy);         // 后照门
  box(g, 0.01, 0.028, 0.012, 0.014, 0.098, 0.09, C.navy);
  ball(g, 0.013, 0, 0.105, -0.02, C.pink);                          // 粉点缀
  ejectionPort(g, 0.025, 0.03, 0.12);                               // 抛壳窗+枪机
  box(g, 0.014, 0.014, 0.05, 0.03, 0.045, 0.12, C.navy, 0, -0.4);   // 拉机柄
  ball(g, 0.011, 0.032, 0.055, 0.145, C.navy);
  box(g, 0.008, 0.014, 0.045, 0.027, -0.02, 0.06, C.orangeDark);    // 保险拨杆
  screw(g, 0.027, -0.03, -0.08); screw(g, -0.027, 0.03, 0.1);
  box(g, 0.052, 0.075, 0.24, 0, 0.005, -0.22, C.cream);            // 护木
  rail(g, 0.047, -0.32, -0.12, 12);                                 // 护木顶导轨
  for (let i = 0; i < 4; i++) {
    box(g, 0.056, 0.02, 0.035, 0, 0.005, -0.14 - i * 0.055, C.orange); // 散热孔
    box(g, 0.058, 0.011, 0.022, 0, 0.005, -0.14 - i * 0.055, C.orangeDark); // 孔内腔
    cylY(g, 0.006, 0.056, 0, -0.028, -0.14 - i * 0.055, C.grey);    // 下排小孔
  }
  cylZ(g, 0.016, 0.14, 0, 0.02, -0.4, C.grey);                      // 枪管
  cylZ(g, 0.021, 0.03, 0, 0.02, -0.42, C.navy);                     // 导气箍
  cylZ(g, 0.026, 0.06, 0, 0.02, -0.49, C.orange);                   // 制退器
  for (let i = 0; i < 3; i++) box(g, 0.056, 0.032, 0.009, 0, 0.02, -0.472 - i * 0.018, C.navy); // 制退器开孔
  box(g, 0.045, 0.13, 0.09, 0, -0.02, 0.22, C.orange, 0, -0.18);   // 枪托
  for (let i = 0; i < 3; i++) box(g, 0.048, 0.01, 0.012, 0, -0.055, 0.2 + i * 0.025, C.orangeDark, 0, -0.18); // 托调节档
  box(g, 0.05, 0.15, 0.03, 0, -0.03, 0.3, C.navy, 0, -0.18);       // 托底板
  box(g, 0.04, 0.15, 0.06, 0, -0.11, -0.03, C.navy, 0, -0.25);     // 弹匣前倾
  magRibs(g, -0.07, -0.042, 3, -0.25);
  box(g, 0.042, 0.02, 0.065, 0, -0.075, -0.045, C.orange, 0, -0.25);
  box(g, 0.044, 0.018, 0.068, 0, -0.182, -0.012, C.orange, 0, -0.25); // 弹匣底盖
  trigger(g, -0.035, 0.045);
  box(g, 0.04, 0.12, 0.055, 0, -0.09, 0.11, C.navy, 0, 0.3);       // 握把
  gripRibs(g, -0.055, 0.1, 4, 0.3);
  return finish('rifle', g, -0.53, 0.02, [0, -0.075, 0.03], false);
}

/** 霰弹枪：粗短。厚机匣粉饰板 + 橙泵木 + 大喇叭枪口，命中助跳的力量感。 */
export function createShotgun() {
  const g = new THREE.Group();
  box(g, 0.06, 0.12, 0.24, 0, 0.01, 0.03, C.white);                // 厚机匣
  box(g, 0.064, 0.06, 0.13, 0, 0.015, 0.05, C.pink);               // 粉饰板
  ball(g, 0.018, 0.033, 0.015, 0.05, C.white);
  ejectionPort(g, 0.035, -0.04, 0.1);                               // 抛壳窗+枪机
  box(g, 0.014, 0.014, 0.045, 0.033, 0.02, 0.03, C.navy, 0, 0.4);   // 拉机柄
  ball(g, 0.012, 0.035, 0.012, 0.052, C.navy);
  rail(g, 0.075, -0.06, 0.12, 10);                                  // 机匣顶导轨
  screw(g, 0.032, -0.035, 0.12); screw(g, -0.032, 0.04, -0.06);
  cylZ(g, 0.027, 0.3, 0, 0.045, -0.24, C.grey);                     // 粗枪管
  cylZ(g, 0.029, 0.012, 0, 0.045, -0.14, C.cream);                  // 枪管高光环
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.028, 0.09, 16), mat(C.orange, 0.45));
  bell.rotation.x = Math.PI / 2; bell.position.set(0, 0.045, -0.43);
  bell.frustumCulled = false; g.add(bell);                          // 大喇叭口
  for (let i = 0; i < 3; i++) {                                     // 喇叭口制退孔上下
    box(g, 0.07, 0.014, 0.01, 0, 0.078, -0.415 - i * 0.022, C.navy);
    box(g, 0.07, 0.014, 0.01, 0, 0.012, -0.415 - i * 0.022, C.navy);
  }
  cylZ(g, 0.03, 0.02, 0, 0.045, -0.478, C.navy);                    // 口内暗面
  cylZ(g, 0.018, 0.022, 0, 0.045, -0.48, C.grey);
  box(g, 0.058, 0.06, 0.2, 0, -0.025, -0.22, C.orange);             // 橙泵木
  for (let i = 0; i < 7; i++) {                                     // 泵木凹槽七道
    box(g, 0.062, 0.045, 0.012, 0, -0.025, -0.145 - i * 0.026, C.orangeDark);
    box(g, 0.063, 0.045, 0.004, 0, -0.025, -0.137 - i * 0.026, C.orangeLight);
  }
  cylZ(g, 0.016, 0.24, 0, -0.075, -0.2, C.grey);                    // 弹仓管
  cylZ(g, 0.021, 0.03, 0, -0.075, -0.33, C.orange);                 // 弹仓盖
  const sling = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.005, 8, 16), mat(C.navy));
  sling.position.set(0, -0.105, -0.18); sling.frustumCulled = false; g.add(sling); // 挂环
  box(g, 0.012, 0.03, 0.012, 0, 0.09, -0.38, C.navy);              // 准星
  ball(g, 0.005, 0, 0.102, -0.38, C.pink);                          // 光纤点
  box(g, 0.05, 0.14, 0.1, 0, -0.02, 0.22, C.navy, 0, -0.2);        // 粗枪托
  box(g, 0.055, 0.16, 0.03, 0, -0.03, 0.3, C.orange, 0, -0.2);
  trigger(g, -0.045, 0.04);
  box(g, 0.045, 0.12, 0.06, 0, -0.1, 0.1, C.navy, 0, 0.3);         // 握把
  gripRibs(g, -0.065, 0.09, 4, 0.3, 0.049);
  return finish('shotgun', g, -0.49, 0.045, [0, -0.06, 0.02], false);
}

/** 狙击枪：长身。长管 + 大瞄镜橙镜圈 + 两脚架。开镜隐藏枪模（hideOnAds）。 */
export function createSniper() {
  const g = new THREE.Group();
  box(g, 0.045, 0.09, 0.26, 0, 0.0, 0.05, C.white);                // 机匣
  box(g, 0.05, 0.045, 0.11, 0, -0.005, 0.08, C.orangeLight);
  box(g, 0.04, 0.11, 0.2, 0, -0.015, 0.27, C.white, 0, -0.16);     // 枪托
  box(g, 0.045, 0.15, 0.03, 0, -0.035, 0.375, C.orange, 0, -0.16); // 托底
  box(g, 0.038, 0.03, 0.13, 0, 0.065, 0.26, C.navy);               // 贴腮板
  ejectionPort(g, 0.01, 0.02, 0.11);                                // 抛壳窗+枪机
  box(g, 0.012, 0.012, 0.05, 0.026, -0.01, 0.09, C.navy, 0, 0.5);   // 拉机柄
  ball(g, 0.013, 0.028, -0.025, 0.115, C.navy);                     // 拉机柄球
  rail(g, 0.052, -0.05, 0.14, 12, 0.03);                            // 机匣导轨
  screw(g, 0.024, -0.03, 0.14); screw(g, -0.024, 0.025, -0.05);
  // 瞄准镜
  cylZ(g, 0.026, 0.2, 0, 0.105, 0.02, C.navy);
  for (let i = 0; i < 4; i++) cylZ(g, 0.028, 0.008, 0, 0.105, -0.05 + i * 0.04, C.grey); // 镜筒防滑环
  cylZ(g, 0.034, 0.045, 0, 0.105, -0.095, C.orange);                // 物镜圈
  cylZ(g, 0.028, 0.01, 0, 0.105, -0.12, C.glass);                   // 镜片
  box(g, 0.006, 0.03, 0.004, 0.012, 0.112, -0.126, C.white, 0.6);   // 镜片反光
  cylZ(g, 0.032, 0.04, 0, 0.105, 0.135, C.orange);                  // 目镜圈
  cylZ(g, 0.03, 0.025, 0, 0.105, 0.165, C.navy);                    // 眼罩
  cylY(g, 0.02, 0.035, 0, 0.145, 0.02, C.navy);                     // 调节塔
  for (let i = 0; i < 8; i++) {                                     // 调节旋钮刻度
    const a = i / 8 * Math.PI * 2;
    box(g, 0.005, 0.012, 0.005, Math.cos(a) * 0.02, 0.16, 0.02 + Math.sin(a) * 0.02, C.orangeLight);
  }
  const sideKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.02, 14), mat(C.navy));
  sideKnob.rotation.z = Math.PI / 2; sideKnob.position.set(0.034, 0.105, 0.02);
  sideKnob.frustumCulled = false; g.add(sideKnob);                  // 侧调节钮
  ball(g, 0.007, 0.046, 0.105, 0.02, C.orange);
  box(g, 0.02, 0.04, 0.03, 0, 0.065, -0.05, C.grey);               // 镜座
  box(g, 0.02, 0.04, 0.03, 0, 0.065, 0.09, C.grey);
  screw(g, 0.012, 0.065, -0.05, 0.005); screw(g, 0.012, 0.065, 0.09, 0.005);
  // 长护木 + 长枪管
  box(g, 0.045, 0.06, 0.34, 0, -0.005, -0.24, C.cream);
  box(g, 0.048, 0.008, 0.3, 0, -0.005, -0.24, C.orange);           // 橙线
  rail(g, 0.029, -0.38, -0.1, 14, 0.03);                            // 护木顶导轨
  for (let i = 0; i < 5; i++) {
    box(g, 0.049, 0.012, 0.04, 0, 0.016, -0.13 - i * 0.06, C.orangeLight); // 散热槽上
    box(g, 0.049, 0.01, 0.04, 0, -0.026, -0.13 - i * 0.06, C.grey);        // 散热槽下
  }
  cylZ(g, 0.014, 0.26, 0, 0.01, -0.53, C.grey);
  cylZ(g, 0.0155, 0.01, 0, 0.01, -0.46, C.cream);                   // 枪管高光环
  cylZ(g, 0.024, 0.08, 0, 0.01, -0.69, C.orange);                   // 制退器
  for (let i = 0; i < 3; i++) {                                     // 制退器上下开孔
    box(g, 0.052, 0.016, 0.009, 0, 0.028, -0.665 - i * 0.025, C.navy);
    box(g, 0.052, 0.016, 0.009, 0, -0.008, -0.665 - i * 0.025, C.navy);
  }
  box(g, 0.038, 0.11, 0.055, 0, -0.095, -0.02, C.navy, 0, -0.15);  // 弹匣
  magRibs(g, -0.07, -0.028, 3, -0.15, 0.042);
  trigger(g, -0.045, 0.06);
  box(g, 0.038, 0.11, 0.05, 0, -0.085, 0.13, C.navy, 0, 0.3);      // 握把
  gripRibs(g, -0.052, 0.12, 4, 0.3, 0.042);
  // 两脚架
  box(g, 0.04, 0.03, 0.06, 0, -0.045, -0.32, C.navy);               // 脚架座
  screw(g, 0.022, -0.045, -0.32, 0.006);
  cylY(g, 0.008, 0.16, -0.045, -0.1, -0.32, C.grey, 0.5);
  cylY(g, 0.008, 0.16, 0.045, -0.1, -0.32, C.grey, -0.5);
  for (const t of [0.35, 0.6, 0.85]) {                              // 脚架伸缩节
    ball(g, 0.011, -0.045 - 0.04 * (t - 0.5), -0.1 - 0.14 * (t - 0.5), -0.32, C.orange);
    ball(g, 0.011, 0.045 + 0.04 * (t - 0.5), -0.1 - 0.14 * (t - 0.5), -0.32, C.orange);
  }
  ball(g, 0.016, -0.085, -0.17, -0.32, C.orange);
  ball(g, 0.016, 0.085, -0.17, -0.32, C.orange);
  return finish('sniper', g, -0.74, 0.01, [0, -0.1, 0.05], true);
}

export const GUN_FACTORIES = {
  knife: createKnife, pistol: createPistol, rifle: createRifle,
  shotgun: createShotgun, sniper: createSniper,
};

/** 一次建好五把：{ knife, pistol, rifle, shotgun, sniper }，每把含 group/muzzle/adsOffset/hideOnAds */
export function createAllGuns() {
  const out = {};
  for (const [id, fn] of Object.entries(GUN_FACTORIES)) out[id] = fn();
  return out;
}

/**
 * 机瞄/开镜过渡：每帧调用。
 * @param gun createXxx() 的返回值
 * @param aiming 是否瞄准中（切换式状态）
 * @param dt 帧间隔秒
 * @param hipPos 腰射位 Vector3（group 当前应回到的位置）
 * 行为：狙击 aiming 时 group.visible=false（开镜隐藏枪模，已定版需求）；
 *       其余武器平滑移到 hipPos+adsOffset（居中下移对齐准星），松开回腰射位。
 */
export function setGunAiming(gun, aiming, dt, hipPos) {
  if (gun.hideOnAds) {
    gun.group.visible = !aiming;
    if (!aiming && hipPos) gun.group.position.copy(hipPos);
    return;
  }
  gun.group.visible = true;
  if (!hipPos) return;
  const target = aiming
    ? hipPos.clone().add(gun.adsOffset).setX(0)   // 机瞄居中
    : hipPos;
  const t = 1 - Math.exp(-14 * dt);               // 与帧率无关的平滑
  gun.group.position.lerp(target, t);
}
