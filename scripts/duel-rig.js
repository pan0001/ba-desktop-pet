import {Quaternion, Vector3, VectorKeyframeTrack} from '../assets/vendor/three/three.module.min.js';

// These rigs have a hidden weapon in their rest pose. When an attack phase
// omits the scale track, stopping the previous clip hides the weapon again.
function restoreWeapon(root, profile) {
  const weapon = root.getObjectByName('Bip001_Weapon');
  if (!weapon || weapon.scale.length() >= .02) return;
  const name = 'Bip001_Weapon.scale';
  const idle = profile.idle?.tracks.find(track => track.name === name);
  if (!idle || idle.getValueSize() !== 3 || !idle.values.every(v => Math.abs(v - 1) < .0001)) return;
  for (const clip of [profile.start, profile.attack, profile.end, profile.reload]) {
    if (!clip || clip.tracks.some(track => track.name === name)) continue;
    clip.tracks.push(new VectorKeyframeTrack(name, [0], idle.values.slice(0, 3)));
  }
}

// The folded tripod is parked underground at 1% scale. Hold its position
// while hidden so this prop cannot change the framing of the whole match.
function parkTripod(clip, fraction, entering) {
  if (!clip) return;
  const index = clip.tracks.findIndex(t => t.name === 'bone_tripod_body1.position');
  if (index < 0) return;
  const original = clip.tracks[index];
  const boundary = clip.duration * fraction;
  const folded = original.createInterpolant().evaluate(boundary);
  const track = original.clone();
  for (let i = 0; i < track.times.length; i++) {
    if (entering ? track.times[i] < boundary : track.times[i] > boundary) {
      track.values.set(folded, i * 3);
    }
  }
  clip.tracks[index] = track;
}

// Keep the ascent, then ease the bird out near the top of the shot. It
// shares the body mesh, so even the nearly invisible tail of the motion
// would otherwise force the camera back throughout the match.
function fitBirdFlight(clip) {
  if (clip?.name !== 'CH0070_Vital_Death') return;
  const index = clip.tracks.findIndex(t => t.name === 'bone_bird_main.position');
  if (index < 0) return;
  const original = clip.tracks[index];
  const height = original.values[2];
  if (height <= 0 || original.getValueSize() !== 3) return;
  const rise = height * .54;
  const ceiling = height + rise;
  if (!original.values.some((value,i) => i % 3 === 2 && value > ceiling)) return;
  const track = original.clone();
  for (let i = 2; i < track.values.length; i += 3) {
    const delta = track.values[i] - height;
    if (delta > 0) track.values[i] = height + rise * Math.tanh(delta / rise);
  }
  clip.tracks[index] = track;
}

// Two CH0266 clips store Bip001 in the parent's already converted Y-up
// space. Undo that transform once so the same local rig fits every pose.
function restoreLocalPose(parent, clip) {
  const position = clip.tracks.find(track => track.name === 'Bip001.position');
  const rotation = clip.tracks.find(track => track.name === 'Bip001.quaternion');
  if (position?.getValueSize() !== 3 || rotation?.getValueSize() !== 4) return;
  const first = new Vector3().fromArray(position.values);
  if (first.y < .003 || Math.abs(first.z) > .001) return;
  parent.updateMatrix();
  const inverse = parent.matrix.clone().invert();
  const orientation = parent.quaternion.clone().invert();
  const q = new Quaternion();
  // Replace only the two tracks, keeping shared accessor buffers intact.
  const p = position.clone(), r = rotation.clone();
  for (let i = 0; i < p.values.length; i += 3) {
    first.fromArray(p.values, i).applyMatrix4(inverse).toArray(p.values, i);
  }
  for (let i = 0; i < r.values.length; i += 4) {
    q.fromArray(r.values, i).premultiply(orientation).normalize().toArray(r.values, i);
  }
  clip.tracks[clip.tracks.indexOf(position)] = p;
  clip.tracks[clip.tracks.indexOf(rotation)] = r;
}

// Operate on the duel's private clips before AnimationMixer binds them.
export function repairDuelRig(model, root, profile) {
  const id = Number(model.id);
  if (id === 228) fitBirdFlight(profile.defeat);
  if (id === 501 && profile.attack?.name === 'CH0335_Normal_Attack_Ing') {
    // This marker sits inside the receiver. In weapon-local space the
    // rail tips stay at z = .00825–.00829, including during recoil.
    const marker = root.getObjectByName('fire_01');
    if (marker?.parent?.name === 'Bip001_Weapon' && Math.abs(marker.position.z - .003555) < .000001) {
      marker.position.z = .00827;
    }
  }
  if (id === 229 || id === 251) restoreWeapon(root, profile);
  if (id === 411) {
    parkTripod(profile.readyStart, .28, true);
    parkTripod(profile.readyEnd, .38, false);
  }
  // This victory begins with a drop from far above the scene. Start the
  // landing at the normal flight height instead of shrinking the full duel.
  if (id === 500 && profile.victory?.name === 'CH0334_Victory_Start') {
    const tracks = profile.victory.tracks;
    const index = tracks.findIndex(t => t.name === 'Bip001.position');
    if (index >= 0 && tracks[index].values[2] > .02) {
      const copy = tracks[index].clone();
      for (let i = 2; i < copy.values.length; i += 3) {
        if (copy.values[i] > .0044) copy.values[i] = .0044 + .09 * (copy.values[i] - .0044);
      }
      tracks[index] = copy;
    }
  }
  if (id !== 343) return;
  const parent = root.getObjectByName('Bip001')?.parent;
  if (parent?.name !== 'bone_root' || Math.abs(parent.rotation.x + Math.PI / 2) > .0001) return;
  if (profile.idle?.name === 'CH0266_Normal_Idle') restoreLocalPose(parent, profile.idle);
  if (profile.victory?.name === 'CH0266_Victory_Start') restoreLocalPose(parent, profile.victory);
}

// These two victory clips park the gun far underground. Exclude only that
// mesh in that clip, for both the fixed camera fit and the rendered pose.
export function duelHolsteredWeapon(model, root) {
  const name = {389:'Hosino_Origninal_Weapon',382:'Haruna_Original_Weapon'}[model.id];
  return name && root.getObjectByName(name);
}
