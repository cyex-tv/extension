import { doc, field, findClient, varArg, varDef, type ApolloLike } from './modlogs';
import { isObject } from '../providers/types';

// Same public fields as Deck's about query, using the site's existing client.
const query = doc('CyexTvCardProfile',[varDef('login','String',true)],[
  field('user',[
    field('id'),field('login'),field('createdAt'),field('chatColor'),
    field('roles',[field('isPartner'),field('isAffiliate'),field('isStaff')]),
    field('followers',[field('totalCount')]),
    field('lastBroadcast',[field('startedAt'),field('title')]),
    field('stream',[field('id')]),
  ],[varArg('login','login')])
]);

export async function profile(client: ApolloLike, login: string) {
  const {data} = await client.query({query,variables:{login},fetchPolicy:'cache-first'});
  if (!isObject(data) || !isObject(data.user)) return null;
  const u = data.user;
  if (typeof u.login !== 'string' || u.login.toLowerCase() !== login) return null;
  const roles = isObject(u.roles) ? u.roles : {};
  const last = isObject(u.lastBroadcast) ? u.lastBroadcast : {};
  return {login,id:u.id,createdAt:u.createdAt,chatColor:u.chatColor,
    roles:{isPartner:roles.isPartner === true,isAffiliate:roles.isAffiliate === true,isStaff:roles.isStaff === true},
    followers:isObject(u.followers) ? u.followers.totalCount : null,
    lastBroadcast:{startedAt:last.startedAt,title:last.title},stream:u.stream ? {} : null};
}

export function listenProfiles(d: Document) {
  const pending = new WeakSet<Element>();
  d.addEventListener('cyextv-profile-request', e => {
    const link = e.target;
    if (!(link instanceof HTMLAnchorElement) || !link.closest('.viewer-card-header__display-name') ||
        link.origin !== d.location.origin || pending.has(link)) return;
    const login = link.pathname.split('/')[1]?.toLowerCase();
    if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return;
    const client = findClient(d,[link]);
    if (!client) return;
    pending.add(link);
    void profile(client, login).then(result => {
      if (result && link.isConnected && link.pathname.split('/')[1]?.toLowerCase() === login)
        link.dispatchEvent(new CustomEvent('cyextv-profile-answer',{detail:JSON.stringify(result)}));
    }).catch(() => {}).finally(() => pending.delete(link));
  });
}
