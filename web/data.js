// Every read and write the page makes. `fs` is the Firestore module and `user` the signed-in Google user,
// both passed in so the rules tests can run this same code. firestore.rules has the final say on each call.
export function makeData(fs, db, user) {
  const { doc, collection, collectionGroup, query, where, orderBy, limit, onSnapshot, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
    deleteField, writeBatch, runTransaction, serverTimestamp, arrayUnion, arrayRemove, FieldPath } = fs;
  const uid = user.uid;
  const at = (...p) => doc(db, ...p);
  const newId = () => doc(collection(db, "teams")).id;
  // 24 random bytes, so an invite link cannot be guessed.
  const newCode = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
  const rows = (s) => s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));

  return {
    uid,
    /* ---------- live data: each returns a function that stops it ---------- */
    watchProfile: (cb, err) => onSnapshot(at("users", uid), (s) => cb(s.data() || null), err),
    watchMyTeams: (cb, err) => onSnapshot(query(collectionGroup(db, "access"), where("uid", "==", uid)),
      (s) => cb(s.docs.map((d) => ({ teamId: d.ref.parent.parent.id, memberId: d.data().memberId }))), err),
    watchRequest: (cb, err) => onSnapshot(at("teamRequests", uid), (s) => cb(s.data() || null), err),
    watchTeam: (t, cb, err) => onSnapshot(at("teams", t), (s) => cb(s.exists() ? { id: t, ...s.data() } : null), err),
    watchMembers: (t, cb, err) => onSnapshot(collection(db, "teams", t, "members"), (s) => cb(rows(s)), err),
    watchOrders: (t, max, cb, err) => onSnapshot(query(collection(db, "teams", t, "orders"), orderBy("date", "desc"), limit(max)), (s) => cb(rows(s)), err),
    watchClaims: (t, cb, err) => onSnapshot(collection(db, "teams", t, "claims"), (s) => cb(rows(s)), err),
    watchMyClaim: (t, cb, err) => onSnapshot(at("teams", t, "claims", uid), (s) => cb(s.data() || null), err),
    watchAllTeams: (cb, err) => onSnapshot(collection(db, "teams"), (s) => cb(rows(s)), err),
    watchRequests: (cb, err) => onSnapshot(query(collection(db, "teamRequests"), where("status", "==", "pending")), (s) => cb(rows(s)), err),

    isSiteAdmin: async () => (await getDoc(at("siteAdmins", uid))).exists(),
    teamName: async (t) => (await getDoc(at("teams", t))).data()?.name || "Team",
    teamMembers: async (t) => rows(await getDocs(collection(db, "teams", t, "members"))),
    allOrders: async (t) => rows(await getDocs(query(collection(db, "teams", t, "orders"), orderBy("date", "desc")))),

    /* ---------- profile ---------- */
    async saveProfile(nickname, bkash, teams) {
      const b = writeBatch(db);
      b.set(at("users", uid), { nickname, bkash, updatedAt: serverTimestamp() }, { merge: true });
      for (const t of teams) b.update(at("teams", t.teamId, "members", t.memberId), { name: nickname, bkash });
      await b.commit();
    },
    // Remembers which member entry is mine in each team, so leaving and rejoining keeps my history.
    saveSeat: (t, memberId) => updateDoc(at("users", uid), { ["seats." + t]: memberId, updatedAt: serverTimestamp() }),
    saveScanCount: (scanDay, scanCount) => updateDoc(at("users", uid), { scanDay, scanCount, updatedAt: serverTimestamp() }),

    /* ---------- team requests ---------- */
    requestTeam: (name, teamName) => setDoc(at("teamRequests", uid), { name, teamName, status: "pending", createdAt: serverTimestamp() }),
    dropRequest: () => deleteDoc(at("teamRequests", uid)),
    rejectRequest: (id) => updateDoc(at("teamRequests", id), { status: "rejected" }),
    // Site admin only. Makes the team with `owner` as its first admin.
    async createTeam(teamName, owner, ownerName, isRequest) {
      const t = newId(), code = newCode(), b = writeBatch(db);
      b.set(at("teams", t), { name: teamName, invite: code, admins: [owner], archived: false, createdAt: serverTimestamp() });
      b.set(at("invites", code), { teamId: t, teamName });
      b.set(at("teams", t, "members", owner), { name: ownerName, uid: owner, active: true, bkash: "" });
      b.set(at("teams", t, "access", owner), { uid: owner, memberId: owner, code, joinedAt: serverTimestamp() });
      if (isRequest) b.update(at("teamRequests", owner), { status: "approved", teamId: t });
      await b.commit();
      return t;
    },
    setArchived: (t, archived) => updateDoc(at("teams", t), { archived }),

    /* ---------- joining and leaving ---------- */
    async openInvite(code) { const s = await getDoc(at("invites", code)); return s.exists() ? s.data() : null; },
    async join(t, code, name, bkash, seat) {
      const memberId = seat || uid, b = writeBatch(db);
      b.set(at("teams", t, "members", memberId), { name, uid, active: true, bkash }, { merge: true });
      b.set(at("teams", t, "access", uid), { uid, memberId, code, joinedAt: serverTimestamp() });
      await b.commit();
    },
    async leave(team, memberId) {
      const b = writeBatch(db);
      if (team.admins.includes(uid)) b.update(at("teams", team.id), { admins: arrayRemove(uid) });
      b.update(at("teams", team.id, "members", memberId), { active: false });
      b.delete(at("teams", team.id, "access", uid));
      await b.commit();
    },

    /* ---------- team admin ---------- */
    addPerson: (t, name) => setDoc(at("teams", t, "members", newId()), { name, uid: "", active: true, bkash: "" }),
    async removePerson(team, m) {
      const b = writeBatch(db);
      if (m.uid && team.admins.includes(m.uid)) b.update(at("teams", team.id), { admins: arrayRemove(m.uid) });
      b.update(at("teams", team.id, "members", m.id), { active: false });
      if (m.uid) b.delete(at("teams", team.id, "access", m.uid));
      await b.commit();
    },
    setAdmin: (t, who, on) => updateDoc(at("teams", t), { admins: on ? arrayUnion(who) : arrayRemove(who) }),
    async newInvite(team) {
      const code = newCode(), b = writeBatch(db);
      b.update(at("teams", team.id), { invite: code });
      b.delete(at("invites", team.invite));
      b.set(at("invites", code), { teamId: team.id, teamName: team.name });
      await b.commit();
    },
    claimName: (t, memberId) => setDoc(at("teams", t, "claims", uid), { memberId, createdAt: serverTimestamp() }),
    dropClaim: (t, who) => deleteDoc(at("teams", t, "claims", who)),
    async approveClaim(t, claim) {
      const b = writeBatch(db);
      b.update(at("teams", t, "members", claim.memberId), { uid: claim.id });
      b.update(at("teams", t, "members", claim.id), { active: false });
      b.update(at("teams", t, "access", claim.id), { memberId: claim.memberId });
      b.delete(at("teams", t, "claims", claim.id));
      await b.commit();
    },

    /* ---------- orders ---------- */
    addOrder: (t, order) => setDoc(at("teams", t, "orders", newId()), { ...order, paid: {}, lastMark: "", createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    // Keeps the paid marks whose debt is unchanged and drops the rest.
    editOrder: (t, id, order) => runTransaction(db, async (tx) => {
      const ref = at("teams", t, "orders", id), old = (await tx.get(ref)).data();
      if (!old) throw new Error("That order no longer exists.");
      const paid = Object.fromEntries(Object.entries(old.paid).filter(([k, m]) => order.transfers[k] && order.transfers[k].amount === m.amount));
      tx.update(ref, { ...order, paid, updatedAt: serverTimestamp() });
    }),
    deleteOrder: (t, id) => deleteDoc(at("teams", t, "orders", id)),
    markPaid: (t, id, debt, memberId, method) => updateDoc(at("teams", t, "orders", id),
      new FieldPath("paid", debt.key), { amount: debt.amount, method, by: memberId, at: serverTimestamp() }, "lastMark", debt.key, "updatedAt", serverTimestamp()),
    undoPaid: (t, id, debt) => updateDoc(at("teams", t, "orders", id), new FieldPath("paid", debt.key), deleteField(), "lastMark", debt.key, "updatedAt", serverTimestamp()),
  };
}
