-- ============================================
-- EXERCISE SEED DATA
-- ~50 common hypertrophy exercises
-- ============================================

INSERT INTO exercises (name, primary_muscle, secondary_muscles, mechanic, default_rep_range, default_rir, min_weight_increment_kg, form_cues, common_mistakes, setup_note, movement_pattern, equipment_required) VALUES

-- ============================================
-- CHEST EXERCISES
-- ============================================
('Barbell Bench Press', 'chest', ARRAY['front_delts', 'triceps_lat_med'], 'compound', ARRAY[6, 10], 2, 2.27,
  ARRAY['Arch upper back, not lower', 'Tuck elbows 45 degrees', 'Touch mid-chest', 'Drive feet into floor'],
  ARRAY['Bouncing bar off chest', 'Flaring elbows 90 degrees', 'Lifting hips off bench'],
  'Set up with eyes under bar, grip slightly wider than shoulders',
  'horizontal_push', ARRAY['barbell', 'bench']),

('Dumbbell Bench Press', 'chest', ARRAY['front_delts', 'triceps_lat_med'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Keep shoulder blades pinched', 'Control the eccentric', 'Press in slight arc'],
  ARRAY['Going too heavy too fast', 'Letting dumbbells drift outward at bottom'],
  'Kick dumbbells up from thighs to start position',
  'horizontal_push', ARRAY['dumbbells', 'bench']),

('Incline Dumbbell Press', 'chest_upper', ARRAY['chest_lower', 'front_delts', 'triceps_lat_med'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['30-45 degree incline', 'Drive through upper chest', 'Full stretch at bottom'],
  ARRAY['Angle too steep (becomes shoulder press)', 'Cutting range of motion short'],
  'Set bench to 30-45 degrees, avoid going higher',
  'horizontal_push', ARRAY['dumbbells', 'adjustable bench']),

('Cable Fly', 'chest', ARRAY['front_delts'], 'isolation', ARRAY[12, 15], 2, 2.27,
  ARRAY['Slight bend in elbows', 'Squeeze at peak contraction', 'Control the stretch'],
  ARRAY['Using too much weight', 'Turning it into a press'],
  'Set cables at chest height for mid-chest focus',
  'horizontal_push', ARRAY['cable machine']),

('Dumbbell Fly', 'chest', ARRAY['front_delts'], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Maintain slight elbow bend', 'Lower until chest stretch', 'Squeeze at top', 'Control the descent'],
  ARRAY['Going too heavy', 'Straightening arms completely', 'Turning into a press'],
  'Lie flat on bench, start with dumbbells above chest',
  'horizontal_push', ARRAY['dumbbells', 'bench']),

('Machine Chest Press', 'chest', ARRAY['front_delts', 'triceps_lat_med'], 'compound', ARRAY[8, 12], 2, 4.54,
  ARRAY['Keep chest up', 'Drive through chest not shoulders', 'Full range of motion'],
  ARRAY['Letting shoulders roll forward', 'Using momentum'],
  'Adjust seat so handles align with mid-chest',
  'horizontal_push', ARRAY['chest press machine']),

('Dips (Chest Focus)', 'chest_lower', ARRAY['chest_upper', 'front_delts', 'triceps_lat_med'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Lean forward 30 degrees', 'Go to 90 degree elbow bend', 'Keep elbows slightly flared'],
  ARRAY['Staying too upright (tricep focus)', 'Going too deep causing shoulder strain'],
  'Use wider grip and lean forward for chest emphasis',
  'horizontal_push', ARRAY['dip bars']),

-- ============================================
-- BACK EXERCISES
-- ============================================
('Barbell Row', 'back', ARRAY['biceps', 'rear_delts', 'forearms'], 'compound', ARRAY[6, 10], 2, 2.27,
  ARRAY['Hinge at hips 45 degrees', 'Pull to lower chest/upper abs', 'Squeeze shoulder blades'],
  ARRAY['Using too much momentum', 'Rounding lower back', 'Standing too upright'],
  'Overhand grip slightly wider than shoulders',
  'horizontal_pull', ARRAY['barbell']),

('Dumbbell Row', 'back', ARRAY['biceps', 'rear_delts', 'forearms'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Keep hips square', 'Pull elbow past torso', 'Full stretch at bottom'],
  ARRAY['Rotating torso excessively', 'Cutting range short'],
  'Brace on bench with opposite hand and knee',
  'horizontal_pull', ARRAY['dumbbell', 'bench']),

('Lat Pulldown', 'lats', ARRAY['biceps', 'upper_back', 'rear_delts'], 'compound', ARRAY[8, 12], 2, 4.54,
  ARRAY['Lean back slightly', 'Pull to upper chest', 'Lead with elbows'],
  ARRAY['Pulling behind neck', 'Using body momentum', 'Grip too wide'],
  'Grip slightly wider than shoulders, lean back 15-20 degrees',
  'vertical_pull', ARRAY['cable machine', 'lat pulldown bar']),

('Pull-Ups', 'lats', ARRAY['biceps', 'upper_back', 'rear_delts', 'forearms'], 'compound', ARRAY[6, 12], 2, 2.27,
  ARRAY['Full hang at bottom', 'Chin over bar', 'Control the descent'],
  ARRAY['Kipping/swinging', 'Half reps', 'Shrugging shoulders'],
  'Overhand grip, hands shoulder width or slightly wider',
  'vertical_pull', ARRAY['pull-up bar']),

('Cable Row', 'back', ARRAY['biceps', 'rear_delts', 'forearms'], 'compound', ARRAY[10, 15], 2, 4.54,
  ARRAY['Keep chest up', 'Pull to lower chest', 'Pause at contraction'],
  ARRAY['Excessive body swing', 'Rounding forward'],
  'Sit with slight knee bend, maintain upright torso',
  'horizontal_pull', ARRAY['cable machine', 'row handle']),

('Chest Supported Row', 'back', ARRAY['biceps', 'rear_delts', 'forearms'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Chest firmly on pad', 'Full stretch at bottom', 'Squeeze at top'],
  ARRAY['Lifting chest off pad', 'Using momentum'],
  'Set bench at 30-45 degrees, lie face down',
  'horizontal_pull', ARRAY['dumbbells', 'incline bench']),

('Deadlift', 'glutes', ARRAY['hamstrings', 'erectors', 'traps', 'forearms', 'quads'], 'compound', ARRAY[5, 8], 3, 2.27,
  ARRAY['Bar over mid-foot', 'Push floor away', 'Lockout with glutes', 'Neutral spine throughout'],
  ARRAY['Rounding lower back', 'Bar drifting forward', 'Hyperextending at top'],
  'Stance hip width, grip just outside legs',
  'hip_hinge', ARRAY['barbell']),

-- ============================================
-- SHOULDER EXERCISES
-- ============================================
('Overhead Press', 'front_delts', ARRAY['triceps_lat_med', 'chest_upper'], 'compound', ARRAY[6, 10], 2, 2.27,
  ARRAY['Brace core tight', 'Press in slight arc', 'Finish with bar over head'],
  ARRAY['Excessive back arch', 'Pressing forward', 'Not finishing lockout'],
  'Start with bar at collar bones, elbows slightly in front',
  'vertical_push', ARRAY['barbell']),

('Dumbbell Shoulder Press', 'front_delts', ARRAY['triceps_lat_med', 'chest_upper'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Keep elbows under wrists', 'Press overhead not forward', 'Control the weight'],
  ARRAY['Elbows drifting back', 'Using leg drive', 'Cutting depth short'],
  'Seated for stricter form, standing for more core engagement',
  'vertical_push', ARRAY['dumbbells']),

('Lateral Raise', 'lateral_delts', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 1.13,
  ARRAY['Slight bend in elbows', 'Lead with elbows not hands', 'Stop at shoulder height'],
  ARRAY['Using momentum', 'Going too heavy', 'Shrugging traps'],
  'Start with arms at sides, palms facing body',
  'shoulder_isolation', ARRAY['dumbbells']),

('Face Pull', 'rear_delts', ARRAY['upper_back', 'mid_lower_traps'], 'isolation', ARRAY[15, 20], 2, 2.27,
  ARRAY['Pull to face level', 'Externally rotate at end', 'Squeeze rear delts'],
  ARRAY['Pulling too low', 'Using too much weight', 'Not rotating'],
  'Set cable at face height, use rope attachment',
  'shoulder_isolation', ARRAY['cable machine', 'rope attachment']),

('Rear Delt Fly', 'rear_delts', ARRAY['upper_back'], 'isolation', ARRAY[12, 15], 2, 1.13,
  ARRAY['Slight bend in elbows', 'Lead with elbows', 'Squeeze at top'],
  ARRAY['Using momentum', 'Not feeling rear delts', 'Going too heavy'],
  'Bent over 45-90 degrees or use pec deck reverse',
  'shoulder_isolation', ARRAY['dumbbells']),

('Front Raise', 'front_delts', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 1.13,
  ARRAY['Raise to eye level', 'Slight bend in elbows', 'Control the descent', 'Avoid swinging'],
  ARRAY['Using momentum', 'Raising too high', 'Going too heavy'],
  'Can use dumbbells, barbell, or cable',
  'shoulder_isolation', ARRAY['dumbbells']),

('Dumbbell Shrug', 'upper_traps', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 2.27,
  ARRAY['Shrug straight up', 'Hold at top briefly', 'Full stretch at bottom', 'Keep arms straight'],
  ARRAY['Rolling shoulders', 'Using momentum', 'Shrugging forward'],
  'Let arms hang at sides, palms facing body',
  'shoulder_isolation', ARRAY['dumbbells']),

('Barbell Shrug', 'upper_traps', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 4.54,
  ARRAY['Shrug straight up toward ears', 'Squeeze at top', 'Control the descent', 'Keep arms straight'],
  ARRAY['Rolling shoulders', 'Using momentum', 'Bending elbows'],
  'Grip slightly wider than shoulders, can use straps for heavy weight',
  'shoulder_isolation', ARRAY['barbell']),

-- ============================================
-- BICEP EXERCISES
-- ============================================
('Barbell Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[8, 12], 2, 2.27,
  ARRAY['Keep elbows pinned to sides', 'Full extension at bottom', 'Squeeze at top'],
  ARRAY['Swinging body', 'Moving elbows forward', 'Cutting range short'],
  'Shoulder width grip, stand with back against wall for stricter form',
  'elbow_flexion', ARRAY['barbell', 'ez curl bar']),

('Dumbbell Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Supinate wrist during curl', 'Control the negative', 'Full stretch at bottom'],
  ARRAY['Using momentum', 'Curling too fast', 'Not supinating'],
  'Can alternate or curl simultaneously',
  'elbow_flexion', ARRAY['dumbbells']),

('Incline Dumbbell Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Let arms hang straight down', 'Keep upper arms still', 'Full stretch'],
  ARRAY['Bringing elbows forward', 'Not going to full extension'],
  'Set bench to 45-60 degrees, arms hang behind body',
  'elbow_flexion', ARRAY['dumbbells', 'incline bench']),

('Hammer Curl', 'biceps', ARRAY['forearms'], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Keep palms facing each other', 'Elbows pinned', 'Control throughout'],
  ARRAY['Swinging', 'Flaring elbows out'],
  'Neutral grip throughout the movement',
  'elbow_flexion', ARRAY['dumbbells']),

('Cable Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 2.27,
  ARRAY['Constant tension throughout', 'Squeeze at top', 'Control negative'],
  ARRAY['Leaning back', 'Using momentum'],
  'Use straight bar or EZ bar attachment',
  'elbow_flexion', ARRAY['cable machine']),

('Preacher Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 12], 2, 2.27,
  ARRAY['Upper arms flat on pad', 'Full stretch at bottom', 'Don''t hyperextend'],
  ARRAY['Cutting range short', 'Moving shoulders'],
  'Adjust pad height so armpits rest on top',
  'elbow_flexion', ARRAY['preacher bench', 'barbell']),

('EZ Bar Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[8, 12], 2, 2.27,
  ARRAY['Keep elbows pinned to sides', 'Full range of motion', 'Squeeze at top', 'Control the negative'],
  ARRAY['Using momentum', 'Swinging body', 'Moving elbows forward'],
  'Angled grip reduces wrist strain compared to straight bar',
  'elbow_flexion', ARRAY['ez curl bar']),

('Concentration Curl', 'biceps', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Brace elbow against inner thigh', 'Full extension at bottom', 'Squeeze at peak', 'Slow controlled movement'],
  ARRAY['Using body momentum', 'Moving elbow off thigh', 'Rushing the movement'],
  'Sit on bench, lean forward, brace elbow on inner thigh',
  'elbow_flexion', ARRAY['dumbbell']),

-- ============================================
-- TRICEP EXERCISES
-- ============================================
('Tricep Pushdown', 'triceps_lat_med', ARRAY['triceps_long'], 'isolation', ARRAY[10, 15], 2, 2.27,
  ARRAY['Keep elbows pinned to sides', 'Full extension', 'Control the return'],
  ARRAY['Elbows moving', 'Using body momentum', 'Partial reps'],
  'Stand upright, slight forward lean okay',
  'elbow_extension', ARRAY['cable machine']),

('Skull Crusher', 'triceps_long', ARRAY['triceps_lat_med'], 'isolation', ARRAY[8, 12], 2, 2.27,
  ARRAY['Lower to forehead or behind head', 'Keep elbows narrow', 'Full extension'],
  ARRAY['Flaring elbows', 'Moving upper arms', 'Going too heavy'],
  'Can use EZ bar or dumbbells, lower behind head for more stretch',
  'elbow_extension', ARRAY['ez curl bar', 'bench']),

('Overhead Tricep Extension', 'triceps_long', ARRAY['triceps_lat_med'], 'isolation', ARRAY[10, 15], 2, 2.27,
  ARRAY['Keep elbows close to head', 'Full stretch at bottom', 'Squeeze at top'],
  ARRAY['Flaring elbows', 'Using momentum', 'Not getting full stretch'],
  'Can use dumbbell, cable, or rope attachment',
  'elbow_extension', ARRAY['dumbbell']),

('Triceps Extension (Dumbbell)', 'triceps_long', ARRAY['triceps_lat_med'], 'isolation', ARRAY[10, 15], 2, 1.13,
  ARRAY['Keep upper arm stationary', 'Full extension at bottom', 'Squeeze triceps at top', 'Control the weight throughout'],
  ARRAY['Swinging the upper arm', 'Using momentum', 'Flaring elbow outward', 'Not achieving full range of motion'],
  'Can be done one arm at a time or both arms with single dumbbell overhead',
  'elbow_extension', ARRAY['dumbbell']),

('Dumbbell Kickback', 'triceps_lat_med', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 1.13,
  ARRAY['Keep upper arm parallel to floor', 'Full extension behind you', 'Squeeze at top', 'Slow controlled movement'],
  ARRAY['Dropping the elbow', 'Using momentum', 'Not fully extending', 'Going too heavy'],
  'Hinge forward at hips, support with opposite hand on bench',
  'elbow_extension', ARRAY['dumbbell']),

('Close Grip Bench Press', 'triceps_lat_med', ARRAY['chest', 'front_delts'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Hands shoulder width or slightly narrower', 'Tuck elbows to sides', 'Touch lower chest'],
  ARRAY['Grip too narrow', 'Flaring elbows', 'Bouncing off chest'],
  'Grip inside smooth rings on barbell',
  'elbow_extension', ARRAY['barbell', 'bench']),

('Dips (Tricep Focus)', 'triceps_lat_med', ARRAY['chest_lower', 'front_delts'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Stay upright', 'Elbows close to body', 'Go to 90 degrees'],
  ARRAY['Leaning too far forward', 'Going too deep'],
  'Narrow grip, stay vertical throughout',
  'elbow_extension', ARRAY['dip bars']),

-- ============================================
-- QUAD EXERCISES
-- ============================================
('Barbell Back Squat', 'quads', ARRAY['glutes', 'adductors', 'erectors'], 'compound', ARRAY[6, 10], 2, 2.27,
  ARRAY['Break at hips and knees together', 'Knees track over toes', 'Maintain neutral spine', 'Drive through whole foot'],
  ARRAY['Knees caving in', 'Excessive forward lean', 'Rising on toes', 'Rounding lower back'],
  'Bar on upper traps, stance shoulder width or slightly wider',
  'squat', ARRAY['barbell', 'squat rack']),

('Leg Press', 'quads', ARRAY['glutes', 'adductors'], 'compound', ARRAY[8, 15], 2, 9.07,
  ARRAY['Full depth without butt rising', 'Push through whole foot', 'Control the eccentric'],
  ARRAY['Letting knees cave', 'Butt coming off pad', 'Partial reps'],
  'Feet shoulder width, middle of platform for quad focus',
  'squat', ARRAY['leg press machine']),

('Leg Extension', 'quads', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 15], 2, 2.27,
  ARRAY['Pause at top contraction', 'Control the negative', 'Keep back against pad'],
  ARRAY['Using momentum', 'Lifting hips', 'Going too fast'],
  'Adjust pad to sit just above ankles',
  'knee_flexion', ARRAY['leg extension machine']),

('Hack Squat', 'quads', ARRAY['glutes', 'adductors'], 'compound', ARRAY[8, 12], 2, 4.54,
  ARRAY['Push through whole foot', 'Don''t lock out aggressively', 'Full depth'],
  ARRAY['Knees caving', 'Heels rising', 'Cutting depth'],
  'Shoulder pads on top, back flat against pad',
  'squat', ARRAY['hack squat machine']),

('Bulgarian Split Squat', 'quads', ARRAY['glutes', 'glute_med', 'adductors'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Front shin vertical', 'Drop back knee down', 'Keep torso upright'],
  ARRAY['Leaning too far forward', 'Front knee caving', 'Back foot too high'],
  'Back foot on bench, front foot 2-3 feet ahead',
  'lunge', ARRAY['dumbbells', 'bench']),

('Walking Lunges', 'quads', ARRAY['glutes', 'glute_med', 'adductors'], 'compound', ARRAY[10, 15], 2, 2.27,
  ARRAY['Take full steps', 'Keep torso upright', 'Push through front heel'],
  ARRAY['Short steps', 'Knee going past toe excessively', 'Leaning forward'],
  'Long strides for glute emphasis, shorter for quads',
  'lunge', ARRAY['dumbbells']),

-- ============================================
-- HAMSTRING EXERCISES
-- ============================================
('Romanian Deadlift', 'hamstrings', ARRAY['glutes', 'erectors', 'forearms', 'traps'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Hinge at hips', 'Keep bar close to body', 'Soft knee bend', 'Feel hamstring stretch'],
  ARRAY['Rounding lower back', 'Bending knees too much', 'Bar drifting forward'],
  'Start standing, hinge back until hamstring stretch',
  'hip_hinge', ARRAY['barbell']),

('Lying Leg Curl', 'hamstrings', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 2.27,
  ARRAY['Don''t lift hips', 'Full range of motion', 'Control the negative'],
  ARRAY['Using momentum', 'Hips rising', 'Cutting range short'],
  'Pad above heels, hips stay down throughout',
  'knee_flexion', ARRAY['leg curl machine']),

('Seated Leg Curl', 'hamstrings', ARRAY[]::TEXT[], 'isolation', ARRAY[10, 15], 2, 2.27,
  ARRAY['Flex fully', 'Control eccentric', 'Keep back against pad'],
  ARRAY['Jerking the weight', 'Lifting off seat', 'Partial reps'],
  'Adjust so knee aligns with machine pivot point',
  'knee_flexion', ARRAY['seated leg curl machine']),

('Good Morning', 'hamstrings', ARRAY['glutes', 'erectors'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Soft knee bend', 'Hinge until parallel', 'Drive hips forward to stand'],
  ARRAY['Rounding back', 'Going too heavy', 'Excessive knee bend'],
  'Bar on upper back like squat, lighter weight than squat',
  'hip_hinge', ARRAY['barbell']),

-- ============================================
-- GLUTE EXERCISES
-- ============================================
('Hip Thrust', 'glutes', ARRAY['hamstrings'], 'compound', ARRAY[8, 12], 2, 2.27,
  ARRAY['Drive through heels', 'Squeeze glutes hard at top', 'Don''t hyperextend lower back'],
  ARRAY['Using lower back', 'Not squeezing at top', 'Bar rolling'],
  'Upper back on bench, bar over hips with pad',
  'hip_hinge', ARRAY['barbell', 'bench', 'barbell pad']),

('Cable Pull Through', 'glutes', ARRAY['hamstrings', 'erectors'], 'compound', ARRAY[12, 15], 2, 4.54,
  ARRAY['Hinge at hips', 'Feel stretch in hamstrings', 'Squeeze glutes at top'],
  ARRAY['Using arms to pull', 'Rounding back', 'Using momentum'],
  'Face away from cable, rope between legs',
  'hip_hinge', ARRAY['cable machine', 'rope attachment']),

('Glute Bridge', 'glutes', ARRAY['hamstrings'], 'isolation', ARRAY[12, 15], 2, 2.27,
  ARRAY['Drive through heels', 'Squeeze glutes at top', 'Keep ribs down'],
  ARRAY['Overarching back', 'Using hamstrings instead of glutes'],
  'Lie on back, feet flat on floor near glutes',
  'hip_hinge', ARRAY['bodyweight', 'dumbbell']),

-- ============================================
-- CALF EXERCISES
-- ============================================
('Standing Calf Raise', 'gastrocnemius', ARRAY['soleus'], 'isolation', ARRAY[12, 20], 2, 4.54,
  ARRAY['Full stretch at bottom', 'Pause at top', 'Keep legs straight'],
  ARRAY['Bouncing', 'Bending knees', 'Cutting range short'],
  'Toes on platform, heels hanging off',
  'calf_raise', ARRAY['calf raise machine']),

('Seated Calf Raise', 'soleus', ARRAY['gastrocnemius'], 'isolation', ARRAY[12, 20], 2, 4.54,
  ARRAY['Full stretch at bottom', 'Pause at peak contraction', 'Control tempo'],
  ARRAY['Bouncing', 'Partial reps', 'Going too fast'],
  'Pad on lower thighs, balls of feet on platform',
  'calf_raise', ARRAY['seated calf raise machine']),

('Leg Press Calf Raise', 'gastrocnemius', ARRAY['soleus'], 'isolation', ARRAY[15, 25], 2, 9.07,
  ARRAY['Only balls of feet on platform', 'Full range of motion', 'Don''t lock knees'],
  ARRAY['Using too much weight', 'Partial reps'],
  'Feet at bottom edge of platform, push through toes',
  'calf_raise', ARRAY['leg press machine']),

-- ============================================
-- AB EXERCISES
-- ============================================
('Cable Crunch', 'abs', ARRAY[]::TEXT[], 'isolation', ARRAY[12, 20], 2, 4.54,
  ARRAY['Crunch rib cage toward pelvis', 'Keep hips still', 'Full stretch at top'],
  ARRAY['Using hip flexors', 'Just bending at hips', 'Going too heavy'],
  'Kneel facing cable, rope behind head',
  'core', ARRAY['cable machine', 'rope attachment']),

('Hanging Leg Raise', 'abs', ARRAY['obliques'], 'compound', ARRAY[10, 15], 2, 0.0,
  ARRAY['Curl pelvis up', 'Control the swing', 'Full range of motion'],
  ARRAY['Just lifting legs (hip flexors)', 'Swinging', 'Partial reps'],
  'Dead hang from bar, can bend knees to make easier',
  'core', ARRAY['pull-up bar']),

('Ab Wheel Rollout', 'abs', ARRAY[]::TEXT[], 'compound', ARRAY[8, 15], 2, 0.0,
  ARRAY['Brace core tight', 'Don''t let hips sag', 'Control the rollout'],
  ARRAY['Hips sagging', 'Not controlling eccentric', 'Going too far too soon'],
  'Start on knees, progress to standing',
  'core', ARRAY['ab wheel']),

('Plank', 'abs', ARRAY['obliques'], 'isolation', ARRAY[30, 60], 2, 0.0,
  ARRAY['Keep body straight', 'Squeeze glutes', 'Don''t let hips sag or pike'],
  ARRAY['Hips too high', 'Hips sagging', 'Not breathing'],
  'Forearms on ground, elbows under shoulders',
  'core', ARRAY['bodyweight'])

-- db reset runs migrations first, THEN this seed. Several later migrations
-- insert exercises whose names also appear above (e.g. Front Raise, Glute
-- Bridge, EZ Bar Curl). Without this clause a plain INSERT hits the UNIQUE(name)
-- constraint on the first collision and aborts the entire seed. DO NOTHING lets
-- the already-present (migration) row win and the rest of the seed proceed.
-- Stock names are unique via a partial index (20261202000001); customs are per owner.
ON CONFLICT (name) WHERE is_custom IS NOT TRUE DO NOTHING;


-- rep_total assignment (ADD 2): explicit model for exercises whose rep
-- boundary drifts. Runs after the insert so it applies whether the row came
-- from the seed or an earlier migration.
UPDATE exercises
SET progression_model = 'rep_total', rep_boundary = 'drifting'
WHERE name = 'Seated Calf Raise';
