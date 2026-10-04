const { createHash } = require('node:crypto');

// Rejects incomplete or unbalanced sessions before publishing any final results.
function finalBalances(game, players) {
  if (game.status !== 'complete' || game.pot !== 0 || game.currentStreet || game.currentTurnSeatIndex != null) throw new Error('Finish every hand before saving results.');
  let buyIns = 0, stacks = 0;
  const rows = players.map(player => {
    if (!Number.isSafeInteger(player.totalBuyIn) || player.totalBuyIn < 0 || !Number.isSafeInteger(player.stack) || player.stack < 0) throw new Error('Invalid final balance.');
    buyIns += player.totalBuyIn; stacks += player.stack;
    return { ...player, net: player.stack - player.totalBuyIn };
  });
  if (!Number.isSafeInteger(buyIns) || !Number.isSafeInteger(stacks) || buyIns !== stacks) throw new Error('Final chips do not balance.');
  return rows;
}

// Generates stable suggested transfers independently of Firestore snapshot ordering.
function suggestedPayments(rows) {
  const debtors = rows.filter(p => p.net < 0).sort((a,b) => a.net - b.net || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(p => ({ id:p.id, remaining:-p.net }));
  const creditors = rows.filter(p => p.net > 0).sort((a,b) => b.net - a.net || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(p => ({ id:p.id, remaining:p.net }));
  const payments = []; let d=0,c=0;
  while (d < debtors.length && c < creditors.length) {
    const amount=Math.min(debtors[d].remaining,creditors[c].remaining);
    payments.push({ from:debtors[d].id,to:creditors[c].id,amount });
    debtors[d].remaining-=amount; creditors[c].remaining-=amount;
    if (!debtors[d].remaining) d++; if (!creditors[c].remaining) c++;
  }
  return payments;
}

// Identifies a transfer without relying on its position in a list.
function paymentKey(payment) { return `${encodeURIComponent(payment.from)}~${encodeURIComponent(payment.to)}`; }

// Reserves one invitation per sender, recipient and target so repeated taps cannot duplicate it.
function invitationKey(kind,targetId,senderUid,recipientUid) { return createHash('sha256').update(JSON.stringify([kind,targetId,senderUid,recipientUid])).digest('hex'); }

// Requires a recent sign-in before an irreversible account deletion can proceed.
function recentAuthentication(auth, now=Date.now()) { return Number.isFinite(auth?.token?.auth_time) && now/1000-auth.token.auth_time >= 0 && now/1000-auth.token.auth_time < 300; }

// Removes a deleted player's name and photo from nested historical identity snapshots while preserving chip amounts.
function redactIdentity(value,uid) {
  if(Array.isArray(value))return value.map(item=>redactIdentity(item,uid));
  if(!value || typeof value!=='object' || Object.getPrototypeOf(value)!==Object.prototype)return value;
  const next=Object.fromEntries(Object.entries(value).map(([key,item])=>[key,redactIdentity(item,uid)]));
  if(['playerId','uid','winnerId','accountUid','id'].some(key=>value[key]===uid)){
    for(const key of ['displayName','playerName'])if(key in next)next[key]='Deleted player';
    if('photoURL' in next)next.photoURL=null;
    delete next.accountUid;
  }
  return next;
}
module.exports={redactIdentity,finalBalances,suggestedPayments,paymentKey,invitationKey,recentAuthentication};
