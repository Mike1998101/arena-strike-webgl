import os, subprocess, sys
B = r'C:\sbapk\as_web\Assets\Audio\Clips'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'audio')
FF = r'C:\ProgramData\chocolatey\bin\ffmpeg.exe'
idx = {}
for root, _, files in os.walk(B):
    for f in files:
        if f.lower().endswith('.wav'):
            idx.setdefault(f, os.path.join(root, f))
M = [
    ('InGameMusic01.wav', 'music_battle.mp3', '128k'),
    ('UnitySampleGame-TitleScreenMusic.wav', 'music_title.mp3', '128k'),
    ('UnitySampleGameDroneMusic-action.wav', 'music_action.mp3', '128k'),
    ('Rifle_Shoot-001.wav', 'rifle_1.mp3', '96k'),
    ('Rifle_Shoot-002.wav', 'rifle_2.mp3', '96k'),
    ('Rifle_Shoot-003.wav', 'rifle_3.mp3', '96k'),
    ('rifle_reload.wav', 'reload_rifle.mp3', '96k'),
    ('Shotgun_Shoot-001.wav', 'shotgun_1.mp3', '96k'),
    ('Shotgun_Shoot-002.wav', 'shotgun_2.mp3', '96k'),
    ('Shotgun_Shoot-003.wav', 'shotgun_3.mp3', '96k'),
    ('Shotgun_reload 1.wav', 'reload_shotgun.mp3', '96k'),
    ('Pistol_Shoot-001.wav', 'pistol_1.mp3', '96k'),
    ('Pistol_Shoot-002.wav', 'pistol_2.mp3', '96k'),
    ('Pistol_Shoot-003.wav', 'pistol_3.mp3', '96k'),
    ('Pistol_Reload.wav', 'reload_pistol.mp3', '96k'),
    ('Robot_gunfire_01.wav', 'smg_1.mp3', '96k'),
    ('Robot_gunfire_02.wav', 'smg_2.mp3', '96k'),
    ('Robot_gunfire_03.wav', 'smg_3.mp3', '96k'),
    ('Robot_gunfire_04.wav', 'smg_4.mp3', '96k'),
    ('Robot_gunfire_05.wav', 'smg_5.mp3', '96k'),
    ('Impact-001.wav', 'impact_1.mp3', '96k'),
    ('Impact-002.wav', 'impact_2.mp3', '96k'),
    ('Impact-003.wav', 'impact_3.mp3', '96k'),
    ('Impact-004.wav', 'impact_4.mp3', '96k'),
    ('Grenade Explode-001.wav', 'explode_1.mp3', '128k'),
    ('Grenade Explode-002.wav', 'explode_2.mp3', '128k'),
    ('Grenade Explode-003.wav', 'explode_3.mp3', '128k'),
    ('Grenade Launcher-001.wav', 'grenade_throw.mp3', '96k'),
    ('BarrelExplode01.wav', 'barrel_explode.mp3', '128k'),
    ('Robot_grenade_bouce01.wav', 'grenade_bounce.mp3', '96k'),
    ('TargetHit-001.wav', 'hitmarker_1.mp3', '96k'),
    ('TargetHit-002.wav', 'hitmarker_2.mp3', '96k'),
    ('Lethal01.wav', 'kill_confirm.mp3', '96k'),
    ('PlayerHit.wav', 'player_hit.mp3', '96k'),
    ('PlayerDead.wav', 'player_dead.mp3', '96k'),
    ('PlayerRespawn.wav', 'player_respawn.mp3', '96k'),
    ('CountdownBeep.wav', 'countdown.mp3', '96k'),
    ('Player_Footstep_01.wav', 'footstep_1.mp3', '96k'),
    ('Player_Footstep_02.wav', 'footstep_2.mp3', '96k'),
    ('Player_Footstep_03.wav', 'footstep_3.mp3', '96k'),
    ('Player_Footstep_04.wav', 'footstep_4.mp3', '96k'),
    ('GirlWeaponGrenadeFire01.wav', 'grenade_throw_alt.mp3', '96k'),
]
os.makedirs(OUT, exist_ok=True)
ok = 0
for src, dst, br in M:
    p = idx.get(src)
    if not p:
        print('MISSING', src); continue
    r = subprocess.run([FF, '-y', '-loglevel', 'error', '-i', p, '-vn', '-codec:a', 'libmp3lame', '-b:a', br, '-ar', '44100',
                        os.path.join(OUT, dst)], capture_output=True)
    if r.returncode == 0:
        ok += 1
    else:
        print('FAIL', src, r.stderr.decode('utf-8', 'replace')[:200])
tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print('converted', ok, '/', len(M), 'total %.2f MB' % (tot / 1e6))
