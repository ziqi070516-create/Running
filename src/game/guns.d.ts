import * as THREE from 'three';

export type GunId = 'knife' | 'pistol' | 'rifle' | 'shotgun' | 'sniper';

export interface GunModel {
  id: GunId;
  group: THREE.Group;
  /** 枪口位置标记：曳光/枪口火光起点，muzzle.getWorldPosition(v) */
  muzzle: THREE.Object3D;
  /** 机瞄时相对腰射位的偏移（居中下移） */
  adsOffset: THREE.Vector3;
  /** true=开镜隐藏枪模（狙击），false=机瞄下移 */
  hideOnAds: boolean;
}

export declare const GUN_COLORS: Record<string, number>;
export declare function createKnife(): GunModel;
export declare function createPistol(): GunModel;
export declare function createRifle(): GunModel;
export declare function createShotgun(): GunModel;
export declare function createSniper(): GunModel;
export declare const GUN_FACTORIES: Record<GunId, () => GunModel>;
export declare function createAllGuns(): Record<GunId, GunModel>;
export declare function setGunAiming(
  gun: GunModel, aiming: boolean, dt: number, hipPos?: THREE.Vector3,
): void;
