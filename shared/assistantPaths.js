// Some catalog versions use a base ID while the directory has a promotion
// suffix. Only match the same character and costume, never another skin.
export function alternatePortrait(src) {
  const match = /^\/assets\/local\/assistant\/(char_\d+_[a-z0-9_]+)\/(sp_)?dyn_illust_([a-z0-9_]+)\.(skel|json)(\?[^#]*)?$/i.exec(src);
  if (!match || (match[1] !== match[3] && !(match[1] === 'char_2014_nian' && match[3] === 'char_2014_nian2'))) return null;
  const [, id, prefix, , ext, query = ''] = match;
  const folder = /^char_\d+_[a-z0-9]+$/i.test(id) ? id + '_2' : id;
  if (folder === id && !prefix && ext === 'skel') return null;
  return '/assets/local/assistant/' + folder + '/dyn_illust_' + match[3] + '.skel' + query;
}
