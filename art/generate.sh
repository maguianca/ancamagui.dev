#!/usr/bin/env bash
# Generates the art on a white background with Nano Banana Pro (2 credits each).
# Existing files in art/raw are kept, so nothing is paid for twice.
cd "$(dirname "$0")"
mkdir -p raw

STYLE="Ultra-sharp photorealistic aerial drone photograph, natural crisp daylight, fine real-world texture, strict 90 degree top-down orthographic overhead view, zero side tilt. Not an illustration, not a drawing, not vector art, not painterly, not cartoon. A single isolated subject centered with margin on a perfectly flat, solid, pure white background, no water, no shadow, no reflection, no text, no border."
BOAT="Bow pointing straight up and stern at the bottom, perfectly vertical in the frame, sails kept centred over the hull, only a little thin rigging, crisp real canvas sails with visible stitching and creases, detailed wooden plank deck."
BLOOM="One real pink cherry blossom flower seen face-on, five translucent veined petals each notched at the tip, tiny delicate stamens with yellow anthers."
PETAL="One single real loose cherry blossom petal, not a whole flower, medium blossom pink all over with fine veins."

declare -A P
P[boat-2]="One small single-sail wooden sailboat with one mast and one broad off-white canvas mainsail. $BOAT"
P[boat-3]="One wooden sloop with a jib and a mainsail on one mast, warm honey-coloured teak deck. $BOAT"
P[boat-4]="One long wooden schooner with two masts one behind the other and two cream canvas sails. $BOAT"
P[boat-5]="One classic wooden gaff cutter with tan weathered canvas sails and a dark mahogany hull. $BOAT"
P[boat-6]="One wooden twin-sail ketch, a tall mast forward and a shorter mast aft, ivory sails, pale oak deck. $BOAT"
P[bloom-2]="$BLOOM Petals slightly cupped with deeper pink edges."
P[bloom-3]="$BLOOM Petals wide open and softly ruffled, pale pink with a rosy centre."
P[petal-1]="$PETAL Broad rounded shape with a small notch, lying flat."
P[petal-2]="$PETAL Narrow elongated shape, gently curved."
P[petal-3]="$PETAL One side edge curled upward, lying diagonally."
P[petal-4]="$PETAL Small heart shape with a deep notch."
P[petal-5]="$PETAL Twisted and half folded over, showing the paler underside."

for name in "${!P[@]}"; do
  [ -f "raw/$name.png" ] && continue
  (
    case $name in boat-*) ar=9:16 ;; *) ar=1:1 ;; esac
    out=$(higgsfield generate create nano_banana_pro --prompt "${P[$name]} $STYLE" \
      --resolution 2k --aspect_ratio $ar --wait --wait-timeout 9m 2>&1)
    url=$(printf '%s\n' "$out" | grep -oE 'https://[^" ]+\.(png|jpe?g|webp)' | tail -1)
    if [ -n "$url" ] && curl -fsSL "$url" -o "raw/$name.png"; then echo "ok   $name"; else echo "FAIL $name: $out"; fi
  )
done
wait
