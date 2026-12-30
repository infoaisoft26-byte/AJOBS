import React, { FormEvent, useState } from "react";
import { AlertCircle, Briefcase, Building2, Calendar, CheckCircle, Computer, DollarSign, Key, Languages, ListTodo, MapPin, Save, Section, ShieldAlert, Target, Type, Upload, Workflow, X } from "lucide-react";
import { auth } from "../firebase";


import { NotificationService } from "../services/notificationService";
import { uploadJobDescription, validateJobDescriptionFile } from "../services/jobDescriptionUploadService";

interface PostJobFormProps {
  userId: string;
  userRole: "recruiter" | "consultancy" | "employer" | "admin" | string;
  userName?: string;
  onJobPosted?: (jobId: string) => void;
  onCancel?: () => void;
}

export default function PostJobForm({ userId, userRole, userName, onJobPosted, onCancel }: PostJobFormProps) {
  const [title, setTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [location, setLocation] = useState("");
  const [workMode, setWorkMode] = useState("Hybrid");
  const [employmentType, setEmploymentType] = useState("Full-time");
  const [salary, setSalary] = useState("");
  const [experience, setExperience] = useState("Mid-Level");
  const [education, setEducation] = useState("");
  const [openPositions, setOpenPositions] = useState(1);
  const [industry, setIndustry] = useState("");
  const [category, setCategory] = useState("");
  const [consultancy, setConsultancy] = useState("");
  const [applyDeadline, setApplyDeadline] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [requiredSkills, setRequiredSkills] = useState("");
  const [languages, setLanguages] = useState("English");
  const [benefits, setBenefits] = useState("");
  const [interviewProcess, setInterviewProcess] = useState("Technical Screening, Architecture Round, HR culture fit");
  const [responsibilities, setResponsibilities] = useState("");
  const [requirements, setRequirements] = useState("");
  const [description, setDescription] = useState("");
  const [jdFile, setJdFile] = useState<File | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [feePolicyConfirmed, setFeePolicyConfirmed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !companyName.trim() || !location.trim() || !description.trim()) {
      setErrorMsg("Please complete the required fields: job title, company, location and job description.");
      return;
    }
    if (!feePolicyConfirmed) {
      setErrorMsg("Please confirm that candidates will never be charged for this job.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const jobId = "job_" + Math.random().toString(36).substr(2, 9);
      const skillsArray = requiredSkills
        .split(",")
        .map(skill => skill.trim())
        .filter(skill => skill.length > 0);

      // Setup user association based on role
      let finalEmployerId = "";
      let finalConsultancy = consultancy;

      if (userRole === "recruiter" || userRole === "employer") {
        // Recruiter/Employer posted job
        finalEmployerId = userId;
      } else if (userRole === "consultancy") {
        // Consultancy posted job
        finalConsultancy = userName || userId; // Set consultancy field to consultancy agency
        finalEmployerId = userId;
      } else {
        finalEmployerId = userId;
      }

      let uploadedJd = null;
      if (jdFile) uploadedJd = await uploadJobDescription(userId, jdFile);

      const newJob = {
        id: jobId,
        title: title.trim(),
        companyName: companyName.trim(),
        location: location.trim(),
        workMode,
        type: employmentType,
        salary: salary.trim(),
        salaryDisclosure: salary.trim() ? "provided" : "not_disclosed",
        datePosted: new Date().toISOString().slice(0, 10),
        validThrough: applyDeadline || expiryDate || "",
        employmentType: [employmentType.toUpperCase().replace(/[^A-Z_]/g, "_")],
        jobLocationType: workMode === "Remote" ? "TELECOMMUTE" : undefined,
        hiringOrganization: { name: companyName.trim() },
        jobLocation: { address: location.trim() },
        experience,
        education: education.trim(),
        openings: openPositions,
        industry,
        category,
        consultancy: finalConsultancy.trim(),
        consultancyId: userRole === "consultancy" ? userId : null,
        consultancyName: userRole === "consultancy" ? finalConsultancy.trim() : null,
        applyDeadline: applyDeadline || "",
        expiryDate: expiryDate || applyDeadline || "",
        skillsRequired: skillsArray,
        languages: languages.trim(),
        benefits: benefits.trim(),
        interviewProcess: interviewProcess.trim(),
        responsibilities: responsibilities.trim(),
        requirements: requirements.trim(),
        description: description.trim(),
        jdFileUrl: uploadedJd?.url || null,
        jdFileName: uploadedJd?.fileName || null,
        jdContentType: uploadedJd?.contentType || null,
        jdFileSize: uploadedJd?.size || null,
        jdStoragePath: uploadedJd?.storagePath || null,
        status: "pending_review",
        approved: false,
        verificationStatus: "pending",
        adminApprovalRequired: true,
        candidateFeePolicyConfirmed: true,
        googlePublishingStatus: "NOT_SUBMITTED",
        submittedByRole: userRole,
        publishedAt: null,
        createdBy: userId,
        employerId: finalEmployerId,
        createdAt: new Date().toISOString(),
      };

      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.uid !== userId) {
        throw new Error("Your login session has expired. Please sign in again.");
      }
      const idToken = await currentUser.getIdToken();
      const response = await fetch("/api/jobs/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ job: newJob })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "Could not submit this job for verification.");
      }
      const submittedJobId = String(result.jobId || jobId);

      // Trigger a notification to current user workspace
      try {
        await NotificationService.triggerEvent({
          userId: userId,
          event: "SYSTEM_BROADCAST",
          title: "💼 Job Vacancy Submitted for Approval",
          message: `Your job posting "${title}" for ${companyName} has been submitted and is pending admin approval.`,
          type: "success",
          link: `jobId=${submittedJobId}`
        });
      } catch (notifErr) {
        console.warn("Notification trigger failed on job save:", notifErr);
      }

      setSuccessMsg(result?.consultancy?.name
        ? `🎉 Job submitted under ${result.consultancy.name}. It is pending AIJOBS approval before going live.`
        : "🎉 Job vacancy submitted! It is pending AIJOBS approval before going live.");
      
      setTimeout(() => {
        if (onJobPosted) {
          onJobPosted(submittedJobId);
        }
      }, 1500);

    } catch (err: any) {
      console.error("Error posting job draft:", err);
      setErrorMsg(`Could not create job posting: ${err.message || err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const roleNormalized = (userRole || "").toLowerCase();
  const isAuthorizedRole = ["recruiter", "employer", "admin", "superadmin", "corporate", "consultancy", "agency"].includes(roleNormalized);

  if (!isAuthorizedRole) {
    return (
      <div className="glass border border-red-500/20 rounded-3xl p-8 space-y-4 max-w-lg mx-auto my-12 text-center bg-neutral-950/60 text-gray-200">
        <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto text-red-400">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white">Role Permission Guard</h3>
        <p className="text-xs text-gray-400 leading-relaxed">
          Job posting capability is restricted to registered <strong className="text-white">Recruiters</strong>, <strong className="text-white">Employers</strong>, and <strong className="text-white">Administrators</strong> as required by security policy.
        </p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-white/10 hover:bg-white/20 text-xs font-bold text-white rounded-xl transition-all cursor-pointer mt-2"
          >
            Return to Dashboard
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="glass border border-white/10 rounded-3xl p-6 md:p-8 space-y-6 max-w-4xl mx-auto bg-neutral-950/40 text-gray-200">
      <div className="flex justify-between items-center border-b border-white/5 pb-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-indigo-400" />
            <span>Create New Job Vacancy</span>
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            Complete the job details in a familiar, structured format. Salary is optional. New jobs start in <strong className="text-amber-400">Pending Approval</strong> status.
          </p>
        </div>
        {onCancel && (
          <button 
            type="button" 
            onClick={onCancel}
            className="p-1.5 hover:bg-white/5 rounded-xl text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-500/15 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-rose-400" />
          <span className="font-bold">{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-500/15 border border-emerald-500/20 rounded-xl text-xs text-emerald-300 flex items-center gap-2 animate-in fade-in">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span className="font-bold">{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 text-xs">
        {/* Section 1: Core details */}
        <div className="bg-white/[0.02] p-4 border border-white/5 rounded-2xl space-y-4">
          <h3 className="text-xs font-black text-white uppercase font-mono tracking-wider text-indigo-400 mb-2">Core Specifications</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Job Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g. Senior Full Stack Engineer"
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500 font-sans"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Employer / Company Name *</label>
              <div className="relative">
                <Building2 className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={e => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Tech Solutions"
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Location / City *</label>
              <div className="relative">
                <MapPin className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  required
                  value={location}
                  onChange={e => setLocation(e.target.value)}
                  placeholder="e.g. Bangalore, India"
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Work Mode</label>
              <select
                value={workMode}
                onChange={e => setWorkMode(e.target.value)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="Remote">Remote</option>
                <option value="Hybrid">Hybrid</option>
                <option value="On-site">On-site</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Employment Type</label>
              <select
                value={employmentType}
                onChange={e => setEmploymentType(e.target.value)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="Full-time">Full-time</option>
                <option value="Part-time">Part-time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Salary (optional)</label>
              <div className="relative">
                <DollarSign className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  required
                  value={salary}
                  onChange={e => setSalary(e.target.value)}
                  placeholder="Optional — e.g. ₹50,000–₹70,000 per month"
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Target Segment Industry</label>
              <input
                type="text"
                value={industry}
                onChange={e => setIndustry(e.target.value)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Job Category</label>
              <input
                type="text"
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Requirements and Experience */}
        <div className="bg-white/[0.02] p-4 border border-white/5 rounded-2xl space-y-4">
          <h3 className="text-xs font-black text-white uppercase font-mono tracking-wider text-indigo-400 mb-2">Requirements & Deadlines</h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400">Experience Required</label>
              <select
                value={experience}
                onChange={e => setExperience(e.target.value)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="Fresher">Fresher (0 years)</option>
                <option value="Junior">Junior (1-3 years)</option>
                <option value="Mid-Level">Mid-Level (3-5 years)</option>
                <option value="Senior">Senior (5+ years)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Required Education</label>
              <input
                type="text"
                value={education}
                onChange={e => setEducation(e.target.value)}
                placeholder="e.g. B.Tech in Computer Science"
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Required Headcount *</label>
              <input
                type="number"
                required
                min="1"
                value={openPositions}
                onChange={e => setOpenPositions(Number(e.target.value) || 1)}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400">Application Deadline (applyDeadline) *</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="date"
                  required
                  value={applyDeadline}
                  onChange={e => setApplyDeadline(e.target.value)}
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Post Expiry Date</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="date"
                  value={expiryDate}
                  onChange={e => setExpiryDate(e.target.value)}
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Assigned Recruiter / Consultancy</label>
              <input
                type="text"
                value={consultancy}
                onChange={e => setConsultancy(e.target.value)}
                disabled={userRole === "consultancy"}
                placeholder={userRole === "consultancy" ? userName : "e.g. Apex Recruitment Partners"}
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400 font-bold">Required Skills (Comma separated) *</label>
              <div className="relative">
                <ListTodo className="absolute left-3 top-2.5 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  required
                  value={requiredSkills}
                  onChange={e => setRequiredSkills(e.target.value)}
                  placeholder="e.g. React, TypeScript, Tailwind CSS, Firestore"
                  className="w-full bg-neutral-900 border border-white/10 rounded-xl pl-10 pr-3 py-2 text-white focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Required Languages</label>
              <input
                type="text"
                value={languages}
                onChange={e => setLanguages(e.target.value)}
                placeholder="e.g. English, German"
                className="w-full bg-neutral-900 border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Detailed descriptive texts */}
        <div className="bg-white/[0.02] p-4 border border-white/5 rounded-2xl space-y-4">
          <h3 className="text-xs font-black text-white uppercase font-mono tracking-wider text-indigo-400 mb-2">Descriptive Fields</h3>

          <div className="space-y-1">
            <label className="block text-gray-400 font-bold">Detailed Job Description & Tech Stack *</label>
            <label className="mb-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-indigo-500/40 bg-indigo-500/5 p-3 hover:bg-indigo-500/10">
              <span className="flex items-center gap-2 text-indigo-200">
                <Upload className="h-4 w-4" />
                <span>{jdFile ? jdFile.name : "Upload full JD (PDF, DOC, DOCX or TXT — max 10 MB)"}</span>
              </span>
              {jdFile && (
                <button type="button" onClick={(event) => { event.preventDefault(); setJdFile(null); }} className="text-rose-300 hover:text-rose-200">
                  <X className="h-4 w-4" />
                </button>
              )}
              <input
                type="file"
                accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0] || null;
                  if (!file) return;
                  try {
                    validateJobDescriptionFile(file);
                    setJdFile(file);
                    setErrorMsg("");
                    if (file.type === "text/plain") {
                      const text = (await file.text()).trim().slice(0, 12000);
                      if (text) setDescription(text);
                    }
                  } catch (error: any) {
                    setJdFile(null);
                    event.target.value = "";
                    setErrorMsg(error?.message || "Could not use this JD file.");
                  }
                }}
              />
            </label>
            <textarea
              required
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Outline general operations, software stack, developer guidelines, etc."
              className="w-full h-24 bg-neutral-900 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 font-sans leading-relaxed resize-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400">Roles & Responsibilities</label>
              <textarea
                value={responsibilities}
                onChange={e => setResponsibilities(e.target.value)}
                placeholder="Outline day-to-day requirements and core functions..."
                className="w-full h-20 bg-neutral-900 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Key Position Requirements</label>
              <textarea
                value={requirements}
                onChange={e => setRequirements(e.target.value)}
                placeholder="Specify preferred credentials, coding milestones, or cloud architecture backgrounds..."
                className="w-full h-20 bg-neutral-900 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-gray-400">Benefits Portfolio</label>
              <textarea
                value={benefits}
                onChange={e => setBenefits(e.target.value)}
                placeholder="e.g. Flexible Vacation policies, stock options, health coverage..."
                className="w-full h-20 bg-neutral-900 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-gray-400">Interview Evaluation Pipeline Workflow</label>
              <textarea
                value={interviewProcess}
                onChange={e => setInterviewProcess(e.target.value)}
                placeholder="Screening Call, Technical Evaluation, Hiring Manager Discussion..."
                className="w-full h-20 bg-neutral-900 border border-white/10 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 text-amber-100 cursor-pointer">
          <input
            type="checkbox"
            checked={feePolicyConfirmed}
            onChange={(e) => setFeePolicyConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4"
            required
          />
          <span>
            <strong className="block text-xs">Candidate Free-Job Policy Confirmation</strong>
            <span className="mt-1 block text-[11px] text-amber-200/80">I confirm this is a real vacancy, the employer has authorized it, and no candidate will be charged for applying, interviewing or placement.</span>
          </span>
        </label>

        {/* Actions buttons */}
        <div className="flex gap-3 justify-end pt-4 border-t border-white/5">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-2.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-xl font-bold cursor-pointer transition-all"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer transition-all flex items-center gap-2 shadow-lg shadow-indigo-600/15 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{isSubmitting ? "Creating Job Draft..." : "Save Job Draft"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
