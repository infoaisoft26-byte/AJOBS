import React from "react";
import { Cloud, Computer, Type } from "lucide-react";
import { parseJsonResponse } from "../../utils/apiHelper";
import { ResumeAnalysis } from "../../types";

export interface AIResumeAnalysisResult {
  parsed: {
    fullName: string;
    email: string;
    phone: string;
    skills: string[];
    experience: Array<{
      role: string;
      company: string;
      duration: string;
      highlights: string[];
    }>;
    education: Array<{
      degree: string;
      school: string;
      year: string;
      score: string;
    }>;
    projects: Array<{
      title: string;
      description: string;
      skills: string[];
    }>;
    languages: string[];
    currentCompany: string;
    designation: string;
    preferredLocation: string;
    expectedSalary: string;
    industry: string;
    role: string;
    missingSkills: {
      technical: string[];
      soft: string[];
      certifications: string[];
    };
    scores: {
      overallScore: number;
      atsCompatibilityScore: number;
      grammarScore: number;
      formattingScore: number;
      professionalSummaryScore: number;
      skillsMatchScore: number;
      experienceScore: number;
      educationScore: number;
      achievementsScore: number;
      keywordOptimizationScore: number;
    };
    salaryPrediction: {
      min: number;
      max: number;
      currency: string;
      base: string;
      basedOn: string;
    };
  };
}

export const ResumeAIService = {
  async analyzeResume(resumeText: string, candidateName: string): Promise<AIResumeAnalysisResult> {
    try {
      const response = await fetch("/api/analyze-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeText, candidateName })
      });

      if (!response.ok) {
        throw new Error("Resume analysis request failed");
      }

      const data = await parseJsonResponse(response);
      return data;
    } catch (error) {
      console.warn("Resume analysis failed:", error);
      throw new Error("Resume analysis is unavailable right now. Please try again later.");
    }
  },

};
