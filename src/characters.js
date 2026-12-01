import { getWorld, RAPIER } from './physics.js';

export function capsuleBody(x, y, z, kinematic) {
  const world = getWorld();
  const desc = kinematic
    ? RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(x, y, z)
    : RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z);
  const body = world.createRigidBody(desc);
  world.createCollider(RAPIER.ColliderDesc.capsule(0.8, 0.35), body);
  if (!kinematic) {
    body.setEnabledRotations(false, true);
    body.setLinearDamping(1.2);
  }
  return body;
}
