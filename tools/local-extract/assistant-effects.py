"""Register existing lobby effect prefabs in the local asset registry."""
import argparse
import json
from pathlib import Path

from extract import locate_client
from fx import AssetEnv, Exporter, scan_cabs, write_atomic


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ids', nargs='+', help='lobby catalog actor IDs')
    parser.add_argument('--game', help='local game data directory')
    args = parser.parse_args()
    root = Path(locate_client(args.game))
    public = Path(__file__).resolve().parents[2] / 'public'
    lobby = public / 'assets/lobby'
    actors = {a['id']: a for a in json.loads((lobby / 'catalog.json').read_text(encoding='utf8'))['actors']}
    registry = lobby / 'native/files.json'
    asset_index = json.loads(registry.read_text(encoding='utf8'))
    groups = asset_index['groups']
    textures_path = lobby / 'native/fx/textures.json'
    texture_index = json.loads(textures_path.read_text(encoding='utf8'))
    env = AssetEnv(root, scan_cabs(root, dirs=('arts/dynchars', 'shaders')))
    exporter = Exporter(env, lobby / 'native')

    for actor_id in args.ids:
        bundle = actors[actor_id]['dynamicBundle']
        prefab = 'dyn_illust_' + Path(bundle).stem
        entry = exporter.prefab(actor_id, env.prefabs(bundle)[prefab], bundle)
        groups['fx/prefabs'][actor_id.lower()] = {'path': '/assets/lobby/native/fx/' + entry['file']}
        print(f'{actor_id}: {len(entry["meshes"])} meshes, {len(entry["textures"])} textures')

    for key, meta in exporter.textures.items():
        row = {'path': '/assets/lobby/native/fx/' + meta['file']}
        if meta.get('half'):
            row['half'] = '/assets/lobby/native/fx/' + meta['half']
        groups['fx/tex'][key] = row
    for key, meta in exporter.meshes.items():
        groups['fx/mesh'][key] = {'path': '/assets/lobby/native/fx/' + meta['file']}
    texture_index['textures'].update(exporter.textures)
    groups['fx']['textures']['path'] = '/assets/lobby/native/fx/textures.json?v=shu-scene1'
    for path, data in ((textures_path, texture_index), (registry, asset_index)):
        write_atomic(path, json.dumps(data, ensure_ascii=False).encode('utf8'))


if __name__ == '__main__':
    main()
