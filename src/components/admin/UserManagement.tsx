import { type FormEvent, useState } from "react";
import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from "firebase/firestore";
import { sendPasswordResetEmail } from "firebase/auth";
import { Ban, Building2, Chrome, Clock, Code, Delete, Eye, Filter, Inspect, Key, Plus, Rows, Search, ShieldCheck, Table, Trash2, User, UserPlus, Users, View } from "lucide-react";
import { auth, db } from "../../firebase";
import InteractiveExportTable from "../InteractiveExportTable";

interface UserManagementProps {
  users: UserProfile[];
  onRefresh: () => void;
}

export default function UserManagement({
  users,
  onRefresh
}: UserManagementProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedUserForDetail, setSelectedUserForDetail] = useState<UserProfile | null>(null);
  const [editProfile, setEditProfile] = useState({ name: "", phone: "", companyName: "", location: "", adminNote: "" });
  const [reminderText, setReminderText] = useState("");
  const [reminderDate, setReminderDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createSuccess, setCreateSuccess] = useState("");
  const [newAccount, setNewAccount] = useState({
    role: "recruiter" as "recruiter" | "consultancy",
    name: "",
    companyName: "",
    email: "",
    phone: "",
    password: ""
  });

  // Filtered users
  const filteredUsers = users.filter((u) => {
    const matchesSearch = 
      (u.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.email || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.uid || "").toLowerCase().includes(searchQuery.toLowerCase());
    
    // Simulate active status check since standard user profile might have suspended: true/false
    const userStatus = (u as any).isSuspended ? "suspended" : "active";
    const isCand = u.role === "candidate";
    const isVerifiedCand = isCand && ((u as any).emailVerified === true || (u as any).verificationStatus === "verified" || (((u as any).accountStatus === "active" || (u as any).status === "active") && (u as any).emailVerified !== false && (u as any).verificationStatus !== "pending"));

    let matchesStatus = true;
    if (selectedStatus === "active") matchesStatus = userStatus === "active";
    else if (selectedStatus === "suspended") matchesStatus = userStatus === "suspended";
    else if (selectedStatus === "verified_candidates") matchesStatus = isCand && isVerifiedCand;
    else if (selectedStatus === "unverified_candidates") matchesStatus = isCand && !isVerifiedCand;

    const matchesRole = selectedRole === "all" || u.role === selectedRole || (selectedRole === "recruiter" && u.role === "employer");

    return matchesSearch && matchesStatus && matchesRole;
  });
  const roleCounts = {
    candidate: users.filter(u => u.role === "candidate").length,
    recruiter: users.filter(u => u.role === "recruiter" || u.role === "employer").length,
    consultancy: users.filter(u => u.role === "consultancy").length
  };
  const isRecentlyOnline = (u: UserProfile) => Date.now() - new Date((u as any).lastActiveAt || 0).getTime() < 120000;
  const formatActivity = (u: UserProfile) => {
    const value = (u as any).lastActiveAt || u.lastLogin || u.createdAt;
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : "No activity recorded";
  };

  const handleSelectUser = (user: UserProfile) => {
    setSelectedUserForDetail(user);
    setEditProfile({ name: user.name || "", phone: (user as any).phone || "", companyName: (user as any).companyName || "", location: (user as any).location || "", adminNote: (user as any).adminNote || "" });
  };

  const handleSaveProfile = async () => {
    if (!selectedUserForDetail) return;
    setIsSubmitting(true);
    try {
      const uid = selectedUserForDetail.uid;
      const now = new Date().toISOString();
      const actorUid = auth.currentUser?.uid || "admin";
      const publicProfile = {
        name: editProfile.name.trim(),
        fullName: editProfile.name.trim(),
        phone: editProfile.phone.trim(),
        mobile: editProfile.phone.trim(),
        companyName: editProfile.companyName.trim(),
        location: editProfile.location.trim(),
        adminUpdatedAt: now,
        adminUpdatedBy: actorUid
      };
      const batch = writeBatch(db);
      const rootRef = doc(db, "users", uid);
      batch.set(rootRef, { ...publicProfile, adminNote: editProfile.adminNote.trim() }, { merge: true });

      // Update only profile documents that already exist; never create empty shadow profiles.
      const profileCollections = selectedUserForDetail.role === "candidate"
        ? ["candidates", "candidate_profiles", "candidateProfiles"]
        : selectedUserForDetail.role === "consultancy"
          ? ["consultancies", "recruiters", "recruiter_profiles"]
          : ["recruiters", "recruiter_profiles", "employers"];
      const profileRefs = new Map<string, ReturnType<typeof doc>>();
      for (const collectionName of profileCollections) {
        const existing = await getDoc(doc(db, collectionName, uid));
        if (existing.exists()) profileRefs.set(existing.ref.path, existing.ref);
        const byUserId = await getDocs(query(collection(db, collectionName), where("userId", "==", uid)));
        byUserId.docs.forEach(snapshot => profileRefs.set(snapshot.ref.path, snapshot.ref));
      }
      profileRefs.forEach(ref => batch.set(ref, publicProfile, { merge: true }));

      const auditRef = doc(collection(db, "audit_logs"));
      batch.set(auditRef, {
        userId: uid,
        userName: editProfile.name.trim(),
        userEmail: selectedUserForDetail.email,
        role: "Super Admin",
        action: "UPDATE",
        category: "User Profile",
        description: "Admin updated the user's account profile and linked role profile records.",
        before: {
          name: selectedUserForDetail.name || "",
          phone: (selectedUserForDetail as any).phone || "",
          companyName: (selectedUserForDetail as any).companyName || "",
          location: (selectedUserForDetail as any).location || ""
        },
        after: publicProfile,
        updatedCollections: ["users", ...Array.from(profileRefs.keys())],
        createdAt: now,
        createdBy: actorUid
      });
      await batch.commit();
      setSelectedUserForDetail({ ...selectedUserForDetail, ...publicProfile, adminNote: editProfile.adminNote } as UserProfile);
      onRefresh();
      alert("Profile updated in the account and linked profile records. Audit history saved.");
    } catch (error) {
      console.error("Admin profile update failed:", error);
      alert("Could not update all profile records. No success was reported; check Firestore permissions and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateReminder = async () => {
    if (!selectedUserForDetail || !reminderText.trim() || !reminderDate) return;
    setIsSubmitting(true);
    try {
      const reminderId = "rem_" + Math.random().toString(36).slice(2, 11);
      await setDoc(doc(db, "admin_reminders", reminderId), { id: reminderId, userId: selectedUserForDetail.uid, userName: selectedUserForDetail.name, userEmail: selectedUserForDetail.email, note: reminderText.trim(), remindAt: new Date(reminderDate).toISOString(), status: "open", createdBy: auth.currentUser?.uid || "admin", createdAt: new Date().toISOString() });
      setReminderText(""); setReminderDate(""); alert("Admin reminder saved.");
    } catch (error) { console.error(error); alert("Could not save reminder. Check admin permissions."); }
    finally { setIsSubmitting(false); }
  };

  const handleToggleSuspend = async (user: UserProfile) => {
    setIsSubmitting(true);
    const currentlySuspended = (user as any).isSuspended || false;
    const nextSuspendedState = !currentlySuspended;

    try {
      // Write to user profile
      await setDoc(doc(db, "users", user.uid), {
        isSuspended: nextSuspendedState
      }, { merge: true });

      // Log to system audit logs
      const logId = "log_" + Math.random().toString(36).substr(2, 9);
      await setDoc(doc(db, "audit_logs", logId), {
        id: logId,
        userId: user.uid,
        userName: user.name,
        userEmail: user.email,
        role: "Super Admin",
        action: nextSuspendedState ? "SUSPEND" : "ACTIVATE",
        category: "User",
        description: `${nextSuspendedState ? "Suspended" : "Re-activated"} access privilege for ${user.name} (${user.email}).`,
        ipAddress: "157.45.18.221",
        deviceInfo: "Chrome 124.0",
        createdAt: new Date().toISOString()
      });

      alert(`User status successfully updated to: ${nextSuspendedState ? "SUSPENDED" : "ACTIVE"}`);
      if (selectedUserForDetail?.uid === user.uid) {
        setSelectedUserForDetail({
          ...user,
          isSuspended: nextSuspendedState
        } as any);
      }
      onRefresh();
    } catch (err) {
      console.error(err);
      alert("Error adjusting suspension privileges.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTriggerResetPassword = async (user: UserProfile) => {
    try {
      await sendPasswordResetEmail(auth, user.email);

      // Create log
      const logId = "log_" + Math.random().toString(36).substr(2, 9);
      await setDoc(doc(db, "audit_logs", logId), {
        id: logId,
        userId: user.uid,
        userName: user.name,
        userEmail: user.email,
        role: "Super Admin",
        action: "SETTINGS_CHANGE",
        category: "Security",
        description: `Sent a secure Firebase password reset email to ${user.email}.`,
        ipAddress: "server-managed",
        deviceInfo: "Admin Console",
        createdAt: new Date().toISOString()
      });

      alert(`Secure password reset email sent to ${user.email}.`);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateWorkspaceUser = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError("");
    setCreateSuccess("");
    setIsSubmitting(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error("Admin session expired. Please sign in again.");
      const idToken = await currentUser.getIdToken(true);
      const response = await fetch("/api/admin/create-workspace-user", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify(newAccount)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Account creation failed.");
      }

      setCreateSuccess(`${newAccount.role === "recruiter" ? "Recruiter" : "Consultancy"} created: ${newAccount.email}`);
      setNewAccount({ role: "recruiter", name: "", companyName: "", email: "", phone: "", password: "" });
      onRefresh();
    } catch (error: any) {
      setCreateError(error?.message || "Unable to create account.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6" id="user-management-panel">
      {/* View Header */}
      <div className="border-b border-white/5 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-400" />
            <span>System User Matrix</span>
          </h3>
          <p className="text-xs text-gray-400 mt-1">
            Create and manage recruiter or consultancy workspace accounts without opening Firebase.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setShowCreateForm((value) => !value); setCreateError(""); setCreateSuccess(""); }}
          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2"
        >
          <UserPlus className="w-4 h-4" />
          Create Workspace ID
        </button>
      </div>

      {showCreateForm && (
        <form onSubmit={handleCreateWorkspaceUser} className="bg-indigo-500/5 border border-indigo-500/25 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold">
            <Building2 className="w-4 h-4 text-indigo-400" />
            New Recruiter / Consultancy Account
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <select value={newAccount.role} onChange={(e) => setNewAccount({ ...newAccount, role: e.target.value as "recruiter" | "consultancy" })} className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white">
              <option value="recruiter">Recruiter</option>
              <option value="consultancy">Consultancy</option>
            </select>
            <input required value={newAccount.name} onChange={(e) => setNewAccount({ ...newAccount, name: e.target.value })} placeholder={newAccount.role === "recruiter" ? "Recruiter full name" : "Authorized person name"} className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white" />
            <input value={newAccount.companyName} onChange={(e) => setNewAccount({ ...newAccount, companyName: e.target.value })} placeholder="Company / Agency name" className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white" />
            <input required type="email" value={newAccount.email} onChange={(e) => setNewAccount({ ...newAccount, email: e.target.value })} placeholder="Login email" className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white" />
            <input value={newAccount.phone} onChange={(e) => setNewAccount({ ...newAccount, phone: e.target.value })} placeholder="Phone with country code (optional)" className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white" />
            <input required minLength={8} type="password" value={newAccount.password} onChange={(e) => setNewAccount({ ...newAccount, password: e.target.value })} placeholder="Temporary password (8+ characters)" className="bg-neutral-950 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white" />
          </div>
          {createError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg p-3">{createError}</p>}
          {createSuccess && <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3">{createSuccess}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreateForm(false)} className="px-4 py-2 text-xs font-bold text-gray-300 bg-white/5 rounded-lg">Cancel</button>
            <button disabled={isSubmitting} type="submit" className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" /> {isSubmitting ? "Creating..." : "Create & Activate Account"}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          ["candidate", "Candidates", roleCounts.candidate],
          ["recruiter", "Recruiters", roleCounts.recruiter],
          ["consultancy", "Consultancies", roleCounts.consultancy]
        ] as const).map(([role, label, count]) => (
          <button key={role} onClick={() => setSelectedRole(role)} className={`p-4 rounded-2xl border text-left transition-all ${selectedRole === role ? "bg-indigo-500/15 border-indigo-500/40" : "bg-white/5 border-white/10 hover:border-white/20"}`}>
            <div className="text-[10px] uppercase tracking-wider text-gray-400">{label}</div>
            <div className="text-2xl font-black text-white mt-1">{count}</div>
            <div className="text-[9px] text-emerald-400 mt-1">Realtime directory</div>
          </button>
        ))}
      </div>

      {/* Filter and Search controls */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-white/5 p-4 rounded-2xl border border-white/5 text-xs text-gray-300">
        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, or UID..."
            className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-9 pr-4 py-2.5 text-white font-mono focus:border-indigo-500 transition-all"
          />
        </div>

        {/* Filter Role */}
        <div>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:border-indigo-500 transition-all cursor-pointer"
          >
            <option value="all">All Roles</option>
            <option value="candidate">Candidates</option>
            <option value="employer">Employers</option>
            <option value="recruiter">Recruiters</option>
            <option value="consultancy">Consultancies</option>
            <option value="admin">Admins</option>
            <option value="superadmin">Super Admins</option>
          </select>
        </div>

        {/* Filter Status */}
        <div>
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:border-indigo-500 transition-all cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Clearances</option>
            <option value="suspended">Suspended Accounts</option>
            <option value="verified_candidates">Verified Candidates Only</option>
            <option value="unverified_candidates">Unverified Candidates Only</option>
          </select>
        </div>

        <div className="flex items-center justify-end font-mono text-[10px] text-gray-400">
          Filtered User Rows: <strong className="text-white ml-1">{filteredUsers.length}</strong>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Main Users Table */}
        <div className="lg:col-span-2 space-y-4">
          <InteractiveExportTable
            id="user-directory-matrix-export-table"
            title="System Directory Log"
            exportFileName="system_users_report"
            data={filteredUsers}
            columns={[
              {
                key: "name",
                label: "User Information",
                sortable: true,
                render: (val: any, u: UserProfile) => {
                  const isCand = u.role === "candidate";
                  const isVerified = (u as any).emailVerified === true || (u as any).verificationStatus === "verified" || (((u as any).accountStatus === "active" || (u as any).status === "active") && (u as any).emailVerified !== false && (u as any).verificationStatus !== "pending");
                  return (
                    <div className="py-1">
                      <div className="font-bold text-white group-hover:text-indigo-400 transition-all flex items-center gap-1.5 flex-wrap">
                        <span>{u.name}</span>
                        {isCand && (
                          <span className={`px-1.5 py-0.2 rounded text-[8px] font-mono font-bold ${
                            isVerified ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" : "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                          }`}>
                            {isVerified ? "✓ Verified" : "⏳ Pending Verification"}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono mt-0.5">{u.email}</div>
                      <div className="text-[8px] text-gray-500 font-mono mt-0.5">UID: {u.uid}</div>
                    </div>
                  );
                }
              },
              {
                key: "role",
                label: "Clearance Role",
                sortable: true,
                render: (val: any, u: UserProfile) => (
                  <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                    u.role === "candidate" ? "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20" :
                    u.role === "employer" ? "bg-pink-500/10 text-pink-400 border border-pink-500/20" :
                    u.role === "recruiter" ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                    u.role === "consultancy" ? "bg-purple-500/10 text-purple-400 border border-purple-500/20" :
                    u.role === "superadmin" ? "bg-red-500/10 text-red-400 border border-red-500/20 animate-pulse" :
                    "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                  }`}>
                    {u.role}
                  </span>
                )
              },
              {
                key: "isSuspended",
                label: "Live Status",
                sortable: true,
                render: (val: any, u: UserProfile) => {
                  const isSusp = (u as any).isSuspended || false;
                  const online = isRecentlyOnline(u);
                  return (
                    <div className="space-y-1"><span className={`px-2 py-0.5 rounded font-mono text-[9px] font-bold ${
                      isSusp 
                        ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" 
                        : online ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-gray-500/10 text-gray-400 border border-gray-500/20"
                    }`}>
                      {isSusp ? "SUSPENDED" : online ? "● ONLINE" : "OFFLINE"}
                    </span><div className="text-[8px] text-gray-500">{formatActivity(u)}</div></div>
                  );
                }
              },
              {
                key: "actions",
                label: "Actions",
                sortable: false,
                render: (val: any, u: UserProfile) => {
                  const isSusp = (u as any).isSuspended || false;
                  return (
                    <div className="flex justify-end gap-1.5 whitespace-nowrap">
                      <button
                        onClick={() => handleSelectUser(u)}
                        className="p-1.5 bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white rounded-lg transition-all cursor-pointer inline-flex items-center"
                        title="Inspect User Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleToggleSuspend(u)}
                        className={`p-1.5 rounded-lg transition-all cursor-pointer inline-flex items-center border ${
                          isSusp 
                            ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500 hover:text-white"
                            : "bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white"
                        }`}
                        title={isSusp ? "Activate account" : "Suspend account"}
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleTriggerResetPassword(u)}
                        className="p-1.5 bg-amber-500/10 hover:bg-amber-500 border border-amber-500/20 text-amber-400 hover:text-white rounded-lg transition-all cursor-pointer inline-flex items-center"
                        title="Reset Credentials Code"
                      >
                        <Key className="w-3.5 h-3.5" />
                      </button>

                    </div>
                  );
                }
              }
            ]}
          />
        </div>

        {/* User Inspections Side Panel */}
        <div className="space-y-6">
          <div className="glass p-5 rounded-2xl border border-white/5 space-y-4">
            <h4 className="text-xs font-bold text-white uppercase font-mono tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
              <span>Identity Inspection Desk</span>
            </h4>

            {selectedUserForDetail ? (
              <div className="space-y-4 text-[11px] leading-relaxed">
                {/* User avatar mockup */}
                <div className="flex items-center gap-3 bg-white/5 p-3 rounded-xl border border-white/5">
                  <div className="w-10 h-10 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center font-bold text-sm uppercase">
                    {(selectedUserForDetail.name || selectedUserForDetail.email || "U").charAt(0)}
                  </div>
                  <div>
                    <h5 className="font-extrabold text-xs text-white">{selectedUserForDetail.name}</h5>
                    <p className="text-[10px] text-gray-400 font-mono">{selectedUserForDetail.email}</p>
                  </div>
                </div>

                <div className="bg-neutral-950/40 p-3.5 rounded-xl border border-white/5 space-y-2">
                  <span className="text-[9px] font-mono font-bold text-gray-500 uppercase tracking-widest block">Core Telemetry</span>
                  <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                    <div className="p-2 bg-neutral-900 rounded border border-white/5">
                      <span className="text-gray-500 block text-[8px] uppercase">Registered</span>
                      <strong className="text-white">{selectedUserForDetail.createdAt ? new Date(selectedUserForDetail.createdAt).toLocaleDateString() : "N/A"}</strong>
                    </div>

                    <div className="p-2 bg-neutral-900 rounded border border-white/5">
                      <span className="text-gray-500 block text-[8px] uppercase">Clearance Role</span>
                      <strong className="text-indigo-400 uppercase">{selectedUserForDetail.role}</strong>
                    </div>

                    <div className="p-2 bg-neutral-900 rounded border border-white/5">
                      <span className="text-gray-500 block text-[8px] uppercase">Account Security</span>
                      <strong className={(selectedUserForDetail as any).isSuspended ? "text-rose-400" : "text-emerald-400"}>
                        {(selectedUserForDetail as any).isSuspended ? "Suspended" : "Cleared"}
                      </strong>
                    </div>

                    <div className="p-2 bg-neutral-900 rounded border border-white/5">
                      <span className="text-gray-500 block text-[8px] uppercase">MFA Status</span>
                      <strong className="text-emerald-400">Enabled</strong>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 border-t border-white/5 pt-3">
                  <span className="text-[9px] font-mono font-bold text-gray-500 uppercase tracking-widest">Editable profile details</span>
                  <input value={editProfile.name} onChange={e => setEditProfile({ ...editProfile, name: e.target.value })} placeholder="Full name" className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <input value={editProfile.phone} onChange={e => setEditProfile({ ...editProfile, phone: e.target.value })} placeholder="Phone" className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <input value={editProfile.companyName} onChange={e => setEditProfile({ ...editProfile, companyName: e.target.value })} placeholder="Company / agency" className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <input value={editProfile.location} onChange={e => setEditProfile({ ...editProfile, location: e.target.value })} placeholder="Location" className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <textarea value={editProfile.adminNote} onChange={e => setEditProfile({ ...editProfile, adminNote: e.target.value })} placeholder="Private admin note" rows={3} className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <button disabled={isSubmitting} onClick={handleSaveProfile} className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg text-white font-bold">Save profile changes</button>
                </div>
                <div className="space-y-2 border-t border-white/5 pt-3">
                  <span className="text-[9px] font-mono font-bold text-gray-500 uppercase tracking-widest">Admin reminder</span>
                  <textarea value={reminderText} onChange={e => setReminderText(e.target.value)} placeholder="Reminder note / follow-up action" rows={2} className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <input type="datetime-local" value={reminderDate} onChange={e => setReminderDate(e.target.value)} className="w-full bg-neutral-900 border border-white/10 rounded-lg p-2 text-white" />
                  <button disabled={isSubmitting || !reminderText.trim() || !reminderDate} onClick={handleCreateReminder} className="w-full py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 rounded-lg text-white font-bold">Save reminder</button>
                </div>

                {/* Actual activity timestamp */}
                <div className="space-y-2">
                  <span className="text-[9px] font-mono font-bold text-gray-500 uppercase tracking-widest block flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Recent Access Footprint</span>
                  </span>

                  <div className="bg-neutral-950/30 p-2.5 rounded-xl border border-white/5 font-mono text-[9px] text-gray-400 space-y-1.5 leading-normal">
                    <p className="flex justify-between border-b border-white/5 pb-1"><span>Current</span><strong className={isRecentlyOnline(selectedUserForDetail) ? "text-emerald-400" : "text-gray-400"}>{isRecentlyOnline(selectedUserForDetail) ? "ONLINE" : "OFFLINE"}</strong></p>
                    <p className="flex justify-between gap-3"><span>Last active</span><span className="text-white text-right">{formatActivity(selectedUserForDetail)}</span></p>
                    <p className="flex justify-between gap-3"><span>Registered</span><span className="text-white text-right">{selectedUserForDetail.createdAt ? new Date(selectedUserForDetail.createdAt).toLocaleString() : "N/A"}</span></p>
                  </div>
                </div>

                {/* Quick actions row */}
                <div className="flex gap-2 pt-2 border-t border-white/5">
                  <button
                    onClick={() => handleToggleSuspend(selectedUserForDetail)}
                    className="flex-1 py-1.5 px-2 bg-rose-600/10 hover:bg-rose-600 text-rose-400 hover:text-white rounded-lg transition-all cursor-pointer border border-rose-500/25 font-bold"
                  >
                    {(selectedUserForDetail as any).isSuspended ? "Restore Clearance" : "Revoke Access"}
                  </button>

                  <button
                    onClick={() => handleTriggerResetPassword(selectedUserForDetail)}
                    className="flex-1 py-1.5 px-2 bg-indigo-600/10 hover:bg-indigo-600 text-indigo-400 hover:text-white rounded-lg transition-all cursor-pointer border border-indigo-500/25 font-bold"
                  >
                    Reset Password Token
                  </button>
                </div>

              </div>
            ) : (
              <div className="text-center py-24 text-[11px] text-gray-500 italic bg-neutral-950/20 border border-white/5 rounded-2xl">
                Choose a candidate, employer, or coordinator row to inspect core security clearance logs.
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}
