"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Button, DataTable, FilterControl, InternalTabs, Modal, PageHeader,
  SearchControl, StatusBadge, TableActionButton, TableActions,
} from "@/components/ui/PortalUI";
import { useDemoData } from "@/features/demo-data/DemoDataProvider";
import { supabase } from "@/lib/supabase/client";
import { useLiveAcademicCoordinator } from "@/features/academic/LiveAcademicCoordinatorProvider";
import { displayCurriculumName, displaySubjectCode } from "@/features/academic/project-academic-display-aliases.mjs";
import { getTrackCode } from "@/features/block-planning/block-planning-seed";
import { getMeetingConflict, summarizeBlockOccupancy } from "@/features/academic/sections-schedules-live-summary.mjs";
import { activateReadyProjectClassSections } from "@/features/academic/project-section-activation-actions";
import {
  assignAdmissionsPhase8Demo,
  listAdmissionsPhase8Candidates,
} from "@/features/admissions/admissions-phase8-demo-actions";
import {
  admissionsPhase8CandidatesForBlock,
  admissionsPhase8ReservationsByBlock,
  admissionsPhase8RosterForBlock,
  admissionsPhase8TransferTargets,
  combinedPhase8Occupied,
  combinedPhase8Available,
  isAdmissionsPhase8Transferable,
  isAdmissionsPhase8Block,
} from "@/features/academic/coordinator-admissions-phase8-roster.mjs";
import { Details, Feedback, Metric } from "@/components/registrar/RegistrarShared";

const TABS = [{ value: "sections", label: "Sections" }, { value: "schedules", label: "Class Schedule" }];
const SYNTHETIC_PLANNING_URL = "/academic-coordinator/sections-schedules?dataset=synthetic";
const ACTIVATION_FEEDBACK_KEY = "plp-coordinator-verified-demo-activation-feedback";
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const YEARS = [1, 2, 3, 4];
const rows = (value) => Array.isArray(value) ? value : [];
const year = (value) => Number(String(value || "").match(/[1-4]/)?.[0]) || 1;
const locked = (item) => Boolean(item?.registrarConfirmed || item?.isConfirmed || ["PUBLISHED", "CONFIRMED", "FINALIZED", "ARCHIVED"].includes(String(item?.status || "").toUpperCase()));
const nameOf = (item) => item?.fullName || item?.name || item?.studentNumber || "Unknown";
const options = (items, value, label) => items.map((item) => ({ value: value(item), label: label(item) }));
const curriculumLabel = (curriculum) => {
  const source = { code: curriculum?.id, name: curriculum?.version || curriculum?.name };
  const label = displayCurriculumName(source);
  return typeof label === "string" ? label : source.name || source.code || "";
};
const timeLabel = (value) => {
  if (!value) return "Not scheduled";
  const match = String(value).match(/^(\d\d?):(\d\d)/);
  if (!match) return String(value);
  const hour = Number(match[1]);
  return String(hour % 12 || 12) + ":" + match[2] + (hour < 12 ? " AM" : " PM");
};
async function fetchVerifiedAdmissions() {
  const { data, error } = await supabase.rpc("coordinator_verified_admissions_v1");
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Verified Admissions response was invalid.");
  return data;
}

function Field({ label, children }) {
  return <label className="field">{label}{children}</label>;
}
function SelectField({ value, onChange, choices, placeholder, required, disabled }) {
  return <select required={required} disabled={disabled} value={value ?? ""} onChange={(event) => onChange(event.target.value)}>
    {placeholder && <option value="">{placeholder}</option>}
    {choices.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
  </select>;
}
function MeetingSubject({ item, classes, subjects }) {
  const entry = classes.find((row) => row.id === item.subjectClassId);
  const subject = subjects.find((row) => row.code === entry?.subjectCode);
  return <>{displaySubjectCode(entry?.subjectCode) || "Unknown"}{subject?.name ? " · " + subject.name : ""}</>;
}

export default function AcademicCoordinatorSectionsSchedules() {
  const liveData = useLiveAcademicCoordinator();
  const isLive = Boolean(liveData);
  const isSyntheticDemo = Boolean(liveData?.isSyntheticDemo);
  const query = useSearchParams();
  const {
    blockPlanning, academicCoordinatorData,
    createBlockSection, updateBlockSection, assignBlockStudents, transferBlockStudent,
    saveBlockMeeting, removeBlockMeeting, finalizeBlockSchedule, resetBlockDemoData,
  } = useDemoData();
  const source = blockPlanning || {};
  const terms = rows(source.terms);
  const colleges = rows(source.colleges);
  const programs = rows(source.programs);
  const curricula = rows(source.curricula).length ? source.curricula : rows(academicCoordinatorData?.curricula);
  const subjects = rows(source.subjects);
  const sections = rows(source.blockSections);
  const students = rows(source.students);
  const assignments = rows(source.assignments);
  const classes = rows(source.subjectClasses);
  const meetings = rows(source.classMeetings);
  const professors = rows(source.professors);
  const rooms = rows(source.rooms);
  const blockCounts = summarizeBlockOccupancy(sections, assignments, students,
    isLive && !isSyntheticDemo ? rows(liveData.registrar?.enrollments) : []);

  const [tab, setTab] = useState(query.get("view") === "schedules" ? "schedules" : "sections");
  const [search, setSearch] = useState("");
  const [college, setCollege] = useState("ALL");
  const [program, setProgram] = useState("ALL");
  const [level, setLevel] = useState("ALL");
  const [term, setTerm] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [scheduleId, setScheduleId] = useState("");
  const [dialog, setDialog] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const [sectionForm, setSectionForm] = useState({ collegeId: "", programCode: "", major: "", curriculumId: "", yearLevel: 1, termId: "", capacity: 40, letter: "A" });
  const [meetingForm, setMeetingForm] = useState({ subjectClassId: "", professorId: "", day: "Mon", start: "08:00", end: "09:30", roomId: "" });
  const [studentIds, setStudentIds] = useState([]);
  const [rosterSearch, setRosterSearch] = useState("");
  const [professorSearch, setProfessorSearch] = useState("");
  const [transferId, setTransferId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [formError, setFormError] = useState("");
  const [activationRunning, setActivationRunning] = useState(false);
  const [verifiedAdmissions, setVerifiedAdmissions] = useState([]);
  const [verifiedAdmissionsError, setVerifiedAdmissionsError] = useState("");
  const [verifiedAdmissionsLoading, setVerifiedAdmissionsLoading] = useState(true);
  const [verifiedSelectedId, setVerifiedSelectedId] = useState("");
  const [verifiedPlacementBusy, setVerifiedPlacementBusy] = useState(false);

  function loadVerifiedAdmissions() {
    return fetchVerifiedAdmissions().then((data) => {
      setVerifiedAdmissions(data);
      setVerifiedAdmissionsError("");
    }).catch((error) => {
      setVerifiedAdmissionsError(error?.message || "Verified Admissions records could not be loaded.");
    }).finally(() => {
      setVerifiedAdmissionsLoading(false);
    });
  }

  function refreshVerifiedAdmissions() {
    setVerifiedAdmissionsLoading(true);
    return loadVerifiedAdmissions();
  }

  useEffect(() => {
    if (!isLive || isSyntheticDemo) return;
    void loadVerifiedAdmissions();
  }, [isLive, isSyntheticDemo]);

  async function placeVerifiedAdmission() {
    if (!section || !verifiedSelectedId || verifiedPlacementBusy) return;
    setVerifiedPlacementBusy(true);
    try {
      const { error } = await supabase.rpc("coordinator_assign_verified_admission_v1", {
        p_block_id: section.id, p_student_id: verifiedSelectedId,
      });
      if (error) throw error;
      setFeedback({ message: "Verified Admissions proposed placement saved. Refresh the section roster to see the new assignment.", warning: false });
      setVerifiedSelectedId("");
      await refreshVerifiedAdmissions();
      close();
      window.location.reload();
    } catch (error) {
      setFeedback({ message: error?.message || "The placement was rejected.", warning: true });
    } finally {
      setVerifiedPlacementBusy(false);
    }
  }

  const [admissionsStudents, setAdmissionsStudents] = useState([]);
  const [admissionsCapacityStudents, setAdmissionsCapacityStudents] = useState(null);
  const [admissionsCapacityError, setAdmissionsCapacityError] = useState("");
  const [admissionsLoading, setAdmissionsLoading] = useState(false);
  const [admissionsLoadedBlockId, setAdmissionsLoadedBlockId] = useState("");
  const [admissionsError, setAdmissionsError] = useState("");
  const [admissionsMode, setAdmissionsMode] = useState("ASSIGN");
  const [admissionsStudentId, setAdmissionsStudentId] = useState("");
  const [admissionsDestinationId, setAdmissionsDestinationId] = useState("");
  const [admissionsReason, setAdmissionsReason] = useState("");
  const [admissionsSaving, setAdmissionsSaving] = useState(false);
  const requestedAdmissionsBlock = useRef("");
  const requestedCapacityVersion = useRef(0);
  const hasLivePhase8Blocks = isLive && !isSyntheticDemo &&
    sections.some((item) => isAdmissionsPhase8Block(item, curricula));

  useEffect(() => {
    if (!hasLivePhase8Blocks) return undefined;
    let current = true;
    const requestVersion = ++requestedCapacityVersion.current;
    // A single read-only candidate fetch covers every block. Never initialize
    // reservations as zero before the authorized snapshot has been retrieved.
    listAdmissionsPhase8Candidates().then((response) => {
      if (!current || requestedCapacityVersion.current !== requestVersion) return;
      if (!response?.ok || !Array.isArray(response.students)) {
        setAdmissionsCapacityStudents(null);
        setAdmissionsCapacityError(response?.message || "Admissions demonstration reservations are unavailable.");
        return;
      }
      setAdmissionsCapacityStudents(response.students);
      setAdmissionsCapacityError("");
    }).catch(() => {
      if (!current || requestedCapacityVersion.current !== requestVersion) return;
      setAdmissionsCapacityStudents(null);
      setAdmissionsCapacityError("Admissions demonstration reservations could not be verified.");
    });
    return () => { current = false; };
  }, [hasLivePhase8Blocks]);

  useEffect(() => {
    if (isLive && (query.get("dataset") === "synthetic") !== isSyntheticDemo) {
      // The provider chooses its dataset on mount, not on query-only navigation.
      window.location.reload();
    }
  }, [isLive, isSyntheticDemo, query]);

  useEffect(() => {
    if (!isSyntheticDemo) return;
    let active = true;
    try {
      const message = window.sessionStorage.getItem(ACTIVATION_FEEDBACK_KEY);
      if (message) {
        Promise.resolve().then(() => {
          if (!active) return;
          window.sessionStorage.removeItem(ACTIVATION_FEEDBACK_KEY);
          setFeedback({ message, warning: false });
        });
      }
    } catch {
      // Activation feedback remains optional when browser storage is disabled.
    }
    return () => { active = false; };
  }, [isSyntheticDemo]);

  const section = sections.find((item) => item.id === sectionId);
  const admissionsProjectBlock = (item) => isLive && !isSyntheticDemo &&
    isAdmissionsPhase8Block(item, curricula);
  const admissionsVisible = admissionsProjectBlock(section);
  const admissionsCanAssign = admissionsVisible && section.status === "PUBLISHED";
  const admissionsCandidates = admissionsVisible && admissionsLoadedBlockId === sectionId
    ? admissionsPhase8CandidatesForBlock(admissionsStudents, section) : [];
  const admissionsRoster = admissionsVisible && admissionsLoadedBlockId === sectionId
    ? admissionsPhase8RosterForBlock(admissionsStudents, section) : [];
  const admissionsDetailRoster = admissionsVisible && Array.isArray(admissionsCapacityStudents)
    ? admissionsPhase8RosterForBlock(admissionsCapacityStudents, section) : [];
  const admissionsAvailable = admissionsCandidates.filter((person) =>
    person.active === true && !person.assignedBlockCode && !person.assignedBlockId);
  const alreadyAssignedAdmissions = rosterSearch.trim()
    ? admissionsCandidates.filter((person) =>
      (person.assignedBlockId || person.assignedBlockCode) &&
      (person.name + " " + person.studentNumber).toLowerCase()
        .includes(rosterSearch.trim().toLowerCase()))
    : [];
  const admissionsDestinationBlocks = admissionsPhase8TransferTargets(sections, section, curricula);
  const selectedAdmissionsStudent = admissionsCandidates.find((person) => person.id === admissionsStudentId);
  const admissionReservationCounts = Array.isArray(admissionsCapacityStudents)
    ? admissionsPhase8ReservationsByBlock(admissionsCapacityStudents, sections, curricula) : null;
  const pendingCapacityLabel = admissionsCapacityError ? "Unavailable" : "Checking...";
  const meeting = meetings.find((item) => item.id === meetingId);
  const termLabel = (item) => terms.find((termItem) => termItem.id === item?.termId)?.label || item?.termId || "Unknown term";
  const programRecord = (item) => programs.find((entry) => entry.code === item?.programCode);
  const collegeId = (item) => item?.collegeId || programRecord(item)?.departmentId || programRecord(item)?.collegeId || programRecord(item)?.department;
  const studentOf = (assignment) => students.find((entry) => entry.id === assignment.studentId);
  const rosterOf = (id) => assignments.filter((item) => item.sectionId === id && ["PROPOSED", "CONFIRMED"].includes(String(item.status).toUpperCase()));
  const reservedAdmissions = (item) => {
    if (!admissionsProjectBlock(item)) return 0;
    return admissionReservationCounts?.get(item.id) ?? null;
  };
  const count = (id) => {
    const original = blockCounts.get(id)?.occupied || 0;
    const block = sections.find((item) => item.id === id);
    return combinedPhase8Occupied(original, reservedAdmissions(block));
  };
  const availablePlaces = (item) => combinedPhase8Available(item?.capacity, count(item?.id));
  const capacityText = (value) => value === null ? pendingCapacityLabel : value;
  const countStatus = (id, status) => blockCounts.get(id)?.[status === "CONFIRMED" ? "confirmed" : "proposed"] || 0;
  const confirmedRecord = (item) => Boolean(item?.registrarConfirmed || item?.isConfirmed ||
    (isLive && !isSyntheticDemo && countStatus(item?.id, "CONFIRMED") > 0));
  const protectedRecord = (item) => locked(item) || confirmedRecord(item);
  const occupancyStatus = (item) => {
    const occupied = count(item.id);
    if (occupied === null) return "UNKNOWN";
    return occupied >= Number(item.capacity) ? "FULL"
      : occupied >= Number(item.capacity) * 0.9 ? "NEAR_FULL" : "OPEN";
  };
  const curriculumOf = (item) => curricula.find((entry) => entry.id === item?.curriculumId)
    || curricula.find((entry) => (entry.program || entry.programCode) === item?.programCode && (entry.major || "") === (item?.major || ""));
  const curriculumSubjects = (item) => {
    const semester = terms.find((termItem) => termItem.id === item?.termId)?.semester;
    return rows(curriculumOf(item)?.assignments).filter((entry) => year(entry.yearLevel) === year(item?.yearLevel)
      && (!semester || String(entry.semester).toLowerCase() === String(semester).toLowerCase()));
  };
  const filtered = sections.filter((item) => {
    const text = [item.code, item.programCode, item.major, programRecord(item)?.name].join(" ").toLowerCase();
    return (college === "ALL" || String(collegeId(item)) === college)
      && (program === "ALL" || item.programCode === program)
      && (level === "ALL" || year(item.yearLevel) === Number(level))
      && (term === "ALL" || item.termId === term)
      && (status === "ALL" || String(item.status).toUpperCase() === status)
      && text.includes(search.toLowerCase().trim());
  });
  const filteredCapacityPending = filtered.some((item) => count(item.id) === null);
  const filteredDemoReservations = filteredCapacityPending ? null :
    filtered.reduce((sum, item) => sum + reservedAdmissions(item), 0);
  const filteredAvailablePlaces = filteredCapacityPending ? null :
    filtered.reduce((sum, item) => sum + availablePlaces(item), 0);
  const chosen = sections.find((item) => item.id === scheduleId && filtered.some((entry) => entry.id === item.id)) || filtered[0];
  const chosenClasses = classes.filter((item) => item.sectionId === chosen?.id);
  const meetingClass = classes.find((item) => item.id === meetingForm.subjectClassId);
  const qualifiedProfessors = professors.filter((item) => item.status === "ACTIVE" &&
    (isLive && !isSyntheticDemo || item.qualifiedSubjectCodes?.includes(meetingClass?.subjectCode)) &&
    item.name.toLowerCase().includes(professorSearch.toLowerCase()));
  const matchingRooms = rooms.filter((item) => item.status === "AVAILABLE" &&
    (isLive && !isSyntheticDemo
      ? (item.capacity == null || item.capacity === "" ||
        (Number.isFinite(Number(item.capacity)) && Number(item.capacity) >= Number(chosen?.capacity || 0)))
      : item.capacity >= Number(chosen?.capacity || 0) && item.types?.includes(meetingClass?.roomType)));
  const chosenMeetings = meetings.filter((item) => chosenClasses.some((entry) => entry.id === item.subjectClassId))
    .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || String(a.start).localeCompare(String(b.start)));
  const meetingStatus = (item) => {
    const sourceClass = classes.find((entry) => entry.id === item.subjectClassId);
    const block = sections.find((entry) => entry.id === sourceClass?.sectionId);
    return block?.status === "PUBLISHED" || ["FINALIZED", "PUBLISHED"].includes(sourceClass?.status)
      ? "PUBLISHED" : "PROPOSED";
  };
  const formCurricula = curricula.filter((item) => (item.program || item.programCode) === sectionForm.programCode);
  const formCurriculum = formCurricula.find((item) => item.id === sectionForm.curriculumId)
    || formCurricula.find((item) => (item.major || "") === sectionForm.major && item.status === "Active")
    || formCurricula.find((item) => (item.major || "") === sectionForm.major);
  const availableCurricula = formCurricula.filter((item) => (item.major || "") === sectionForm.major && item.status === "Active");
  const trackCode = getTrackCode(sectionForm.programCode, sectionForm.major);
  const prefix = trackCode + "-" + year(sectionForm.yearLevel);
  const firstFreeLetter = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find((letter) => !sections.some((item) => item.termId === sectionForm.termId && item.code === prefix + letter)) || "";
  const generatedCode = prefix + (sectionForm.letter || firstFreeLetter);
  const nextLetter = (programCode, major, yearLevel, termId) =>
    [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find((letter) => !sections.some((item) => item.termId === termId
      && item.code === getTrackCode(programCode, major) + "-" + year(yearLevel) + letter)) || "";
  const roster = section ? rosterOf(section.id) : [];
  const candidates = section ? students.filter((student) => student.programCode === section.programCode
    && (student.major || "") === (section.major || "") && year(student.yearLevel) === year(section.yearLevel)
    && !assignments.some((entry) => entry.studentId === student.id && entry.termId === section.termId
      && ["PROPOSED", "CONFIRMED"].includes(String(entry.status).toUpperCase()))) : [];
  const allowed = candidates.filter((student) => student.status === "ACTIVE"
    && (!student.curriculumId || student.curriculumId === section?.curriculumId) && student.eligible !== false
    && !["INELIGIBLE", "RESTRICTED", "BLOCKED"].includes(String(student.eligibilityStatus).toUpperCase()));
  const destinations = section ? sections.filter((item) => item.id !== section.id && item.termId === section.termId
    && item.programCode === section.programCode && (item.major || "") === (section.major || "")
    && year(item.yearLevel) === year(section.yearLevel) && item.curriculumId === section.curriculumId
    && !confirmedRecord(item) && count(item.id) !== null &&
    count(item.id) < Number(item.capacity)) : [];

  function close() { setDialog(""); setFormError(""); }
  async function activateDemoTimetables() {
    if (!isLive || !isSyntheticDemo || activationRunning) return;
    setActivationRunning(true);
    try {
      const answer = await activateReadyProjectClassSections();
      setFeedback({ message: answer.message, warning: !answer.ok });
      if (answer.ok) {
        try {
          window.sessionStorage.setItem(ACTIVATION_FEEDBACK_KEY, answer.message);
        } catch {
          // Reload still refreshes the synthetic dataset without session storage.
        }
        // The Coordinator provider does not expose refresh in its context.
        // Reload to re-fetch the explicitly selected synthetic dataset.
        window.location.reload();
      }
    } catch {
      setFeedback({ warning: true, message: "Verified classroom timetable activation was not completed." });
    } finally {
      setActivationRunning(false);
    }
  }
  async function result(response, fallback) {
    try {
      const outcome = await response;
      const success = Boolean(outcome?.ok);
      const message = outcome?.message || (success ? fallback : "Unable to complete this action.");
      setFeedback({ message, warning: !success });
      setFormError(success ? "" : message);
      if (success) close();
      return success;
    } catch {
      const message = "The academic planning change could not be saved. Check your connection and try again.";
      setFeedback({ message, warning: true });
      setFormError(message);
      return false;
    }
  }
  function openSection(item = null) {
    const first = item?.programCode || programs[0]?.code || "";
    const initialMajor = item?.major || "";
    const activeCurriculum = curricula.find((entry) => (entry.program || entry.programCode) === first && (entry.major || "") === initialMajor && entry.status === "Active");
    setSectionId(item?.id || "");
    setSectionForm({
      collegeId: item?.collegeId || collegeId({ programCode: first }) || "",
      programCode: first,
      major: initialMajor,
      curriculumId: item?.curriculumId || activeCurriculum?.id || "",
      yearLevel: year(item?.yearLevel),
      termId: item?.termId || terms[0]?.id || "",
      capacity: Number(item?.capacity ?? 40),
      letter: item?.letter || nextLetter(first, item?.major || "", year(item?.yearLevel), item?.termId || terms[0]?.id) || "A",
    });
    setFormError("");
    setDialog("section-form");
  }
  function submitSection(event) {
    event.preventDefault();
    const edit = sections.find((item) => item.id === sectionId);
    if (edit && protectedRecord(edit)) {
      setFormError("Published or Registrar-confirmed blocks require a separate authorized correction.");
      return;
    }
    const selectedCurriculum = availableCurricula.find((item) => item.id === sectionForm.curriculumId);
    const values = { ...sectionForm, yearLevel: Number(sectionForm.yearLevel), capacity: Number(sectionForm.capacity),
      code: edit?.code || generatedCode, curriculumId: edit?.curriculumId || selectedCurriculum?.id,
      collegeId: edit?.collegeId || collegeId({ programCode: sectionForm.programCode }),
      trackCode: getTrackCode(sectionForm.programCode, sectionForm.major) };
    if (!values.code || !/^[A-Z]$/.test(sectionForm.letter)) { setFormError("Choose a valid block letter from A to Z."); return; }
    result(edit ? updateBlockSection(edit.id, values) : createBlockSection(values), "Block section saved.");
  }
  function showSection(item, mode = "details") {
    setSectionId(item.id);
    setStudentIds([]);
    setRosterSearch("");
    setFormError("");
    setDialog(mode);
    if (mode === "roster" && admissionsProjectBlock(item)) {
      loadAdmissionsRoster(item);
    }
  }
  async function loadAdmissionsRoster(block) {
    if (!admissionsProjectBlock(block)) return;
    requestedAdmissionsBlock.current = block.id;
    const requestVersion = ++requestedCapacityVersion.current;
    setAdmissionsCapacityStudents(null);
    setAdmissionsCapacityError("");
    setAdmissionsStudents([]);
    setAdmissionsLoadedBlockId("");
    setAdmissionsError("");
    setAdmissionsLoading(true);
    try {
      const response = await listAdmissionsPhase8Candidates({ blockId: block.id });
      if (requestedAdmissionsBlock.current !== block.id) return;
      if (response?.ok !== true || !Array.isArray(response.students)) {
        const message = response?.message || "Admissions candidates are not available for this block.";
        setAdmissionsError(message);
        if (requestedCapacityVersion.current === requestVersion) setAdmissionsCapacityError(message);
        return;
      }
      setAdmissionsStudents(response.students);
      setAdmissionsLoadedBlockId(block.id);
      if (requestedCapacityVersion.current === requestVersion) {
        setAdmissionsCapacityStudents(response.students);
        setAdmissionsCapacityError("");
      }
    } catch {
      if (requestedAdmissionsBlock.current === block.id) {
        setAdmissionsError("Admissions students could not be loaded. Refresh the authorized roster.");
        if (requestedCapacityVersion.current === requestVersion) {
          setAdmissionsCapacityError("Admissions demonstration reservations could not be verified.");
        }
      }
    } finally {
      if (requestedAdmissionsBlock.current === block.id) setAdmissionsLoading(false);
    }
  }
  function openAdmissionsEditor(mode, studentId = "") {
    if (!admissionsVisible) return;
    setAdmissionsMode(mode);
    setAdmissionsStudentId(studentId);
    setAdmissionsDestinationId("");
    setAdmissionsReason("");
    setFormError("");
    setDialog("admissions-editor");
  }
  async function submitAdmissionsAssignment(event) {
    event.preventDefault();
    if (!admissionsVisible || admissionsSaving) return;
    const student = admissionsCandidates.find((person) => person.id === admissionsStudentId);
    const destination = admissionsMode === "TRANSFER"
      ? admissionsDestinationBlocks.find((item) => item.id === admissionsDestinationId)
      : section;
    if (!student?.active || !destination || !admissionsReason.trim() ||
        (admissionsMode === "ASSIGN" && !admissionsCanAssign) ||
        (admissionsMode === "TRANSFER" &&
          (!isAdmissionsPhase8Transferable(student) ||
          !(student.assignedBlockId === section.id ||
            (!student.assignedBlockId && student.assignedBlockCode === section.code)))) ||
        (admissionsMode === "ASSIGN" && (student.assignedBlockId || student.assignedBlockCode))) {
      setFormError("Select an authorized Admissions student, matching project block, and assignment reason.");
      return;
    }
    setAdmissionsSaving(true);
    try {
      const response = await assignAdmissionsPhase8Demo({
        studentId: student.id, blockId: destination.id, reason: admissionsReason.trim(),
      });
      if (!response?.ok) {
        setFormError(response?.message || "The demonstration assignment was rejected.");
        return;
      }
      setFeedback({ message: response.message || "Admissions demonstration placement saved.", warning: false });
      setFormError("");
      setDialog("roster");
      await loadAdmissionsRoster(section);
    } catch {
      setFormError("The Admissions demonstration change could not be verified. Refresh the roster.");
    } finally {
      setAdmissionsSaving(false);
    }
  }
  function clearFilters() {
    setSearch("");
    setCollege("ALL");
    setProgram("ALL");
    setLevel("ALL");
    setTerm("ALL");
    setStatus("ALL");
    setScheduleId("");
  }
  function openSchedule(item) {
    clearFilters();
    setScheduleId(item.id);
    setTab("schedules");
    close();
  }
  function editMeeting(item = null, classItem = null) {
    setMeetingId(item?.id || "");
    setProfessorSearch("");
    const related = classes.find((entry) => entry.id === item?.subjectClassId) || classItem || chosenClasses[0];
    setMeetingForm({ subjectClassId: related?.id || "", professorId: related?.professorId || "",
      day: item?.day || "Mon", start: item?.start || "08:00", end: item?.end || "09:30", roomId: item?.roomId || "" });
    setFormError("");
    setDialog("meeting-form");
  }
  function saveMeeting(event) {
    event.preventDefault();
    if (protectedRecord(chosen)) {
      setFormError("This schedule is published or contains confirmed enrollment.");
      return;
    }
    const payload = { ...meetingForm, ...(meetingId ? { id: meetingId, meetingId } : {}) };
    const conflict = getMeetingConflict(payload, meetings, classes);
    if (conflict) { setFormError(conflict); return; }
    result(saveBlockMeeting(payload), "Proposed class meeting saved.");
  }
  function openTransfer(studentId) {
    setTransferId(studentId);
    setDestinationId("");
    setTransferReason("");
    setFormError("");
    setDialog("transfer");
  }

  const all = { value: "ALL", label: "All" };
  return (
    <div className="block-planning">
      <PageHeader title="Sections & Schedules" description="Plan block sections, student assignments, subject classes and weekly meeting times across academic terms." />
      <InternalTabs items={TABS} selected={tab} onSelect={(value) => { setTab(value); close(); setFeedback(null); }} label="Sections and class schedule navigation" panelCard>
      <p className="portal-demo-caption block-note"><strong>{isSyntheticDemo ? "Supabase Synthetic Demo Planning" : isLive ? "Live Academic Planning" : "Demo Planning"}</strong> · Proposed block assignments and planned schedules are separate from Registrar-confirmed enrollment.</p>
        {feedback && <Feedback message={feedback.message} warning={feedback.warning} />}
        {isLive && !isSyntheticDemo ? <div className="notice" role="note" style={{ marginBlock: 12 }}>
          <strong>Project demonstration section activation</strong>
          <p>Activate verified fictional sections for student enrollment from the separate synthetic dataset. This view remains focused on live academic planning.</p>
          <Link className="portal-button portal-button-secondary" href={SYNTHETIC_PLANNING_URL}>Open Synthetic Demo Planning</Link>
        </div> : null}
        {isLive && isSyntheticDemo ? <div className="action-row" style={{ marginBlock: 12, justifyContent: "flex-end" }}>
          <span>Only validated fictional blocks are activated. Draft and institutional sections stay unchanged.</span>
          <Button disabled={activationRunning} onClick={activateDemoTimetables}>
            {activationRunning ? "Activating verified sections..." : "Activate Verified Demo Sections"}
          </Button>
        </div> : null}
        <div className="toolbar block-filters">
          <SearchControl value={search} onChange={setSearch} label="Search block sections" placeholder="Search block, program or major" />
          <FilterControl label="College" value={college} onChange={(value) => { setCollege(value); setProgram("ALL"); }}
            options={[{ ...all, label: "All Colleges" }, ...options(colleges, (item) => item.id, (item) => item.name || item.code || item.id)]} />
          <FilterControl label="Program" value={program} onChange={setProgram}
            options={[{ ...all, label: "All Programs" }, ...options(programs.filter((item) => college === "ALL" || String(collegeId({ programCode: item.code })) === college), (item) => item.code, (item) => item.code + " · " + item.name)]} />
          <FilterControl label="Year Level" value={level} onChange={setLevel}
            options={[{ ...all, label: "All Year Levels" }, ...options(YEARS, String, (item) => "Year " + item)]} />
          <FilterControl label="Academic Term" value={term} onChange={setTerm}
            options={[{ ...all, label: "All Terms" }, ...options(terms, (item) => item.id, (item) => item.label || item.id)]} />
          <FilterControl label="Status" value={status} onChange={setStatus}
            options={[{ ...all, label: "All Statuses" }, ...options([...new Set(["DRAFT", "PUBLISHED", ...sections.map((item) => item.status).filter(Boolean)])], String, (item) => item === "DRAFT" ? "Draft" : item === "PUBLISHED" ? "Published" : item)]} />
          <Button variant="ghost" onClick={clearFilters}>Clear Filters</Button>
        </div>
        {tab === "sections" ? <>
          <div className="stats-grid block-stats">
            <Metric label="Block Sections" value={filtered.length} />
            <Metric label="Planned Capacity" value={filtered.reduce((sum, item) => sum + Number(item.capacity), 0)} />
            <Metric label="Proposed Assignments" value={filtered.reduce((sum, item) => sum + countStatus(item.id, "PROPOSED"), 0)} />
            <Metric label="Confirmed Assignments" value={filtered.reduce((sum, item) => sum + countStatus(item.id, "CONFIRMED"), 0)} />
            {hasLivePhase8Blocks ? <Metric label="Admissions Demo Reservations"
              value={capacityText(filteredDemoReservations)} /> : null}
            <Metric label="Available Places" value={capacityText(filteredAvailablePlaces)} />
            <Metric label="Full Sections" value={capacityText(filteredCapacityPending
              ? null : filtered.filter((item) => occupancyStatus(item) === "FULL").length)} />
            <Metric label="Needs Attention" value={capacityText(filteredCapacityPending
              ? null : filtered.filter((item) => occupancyStatus(item) === "NEAR_FULL").length)}
              hint="At least 90% occupied" />
          </div>
          <div className="section-header block-heading"><h2>Block Section Management</h2>
            <div className="action-row">{!isLive && <Button variant="secondary" onClick={() => setDialog("reset")}>Reset Demo Planning</Button>}
              <Button disabled={isSyntheticDemo} onClick={() => openSection()}>Create Block Section</Button></div></div>
          <div className="block-section-table">
            <DataTable rowKey="id" rows={filtered} emptyMessage="No block sections match your filters." columns={[
              { key: "identity", label: "Block Identity", render: (item) => <div className="block-section-identity">
                <strong className="block-section-code">{item.code}</strong>
                <div className="block-section-identity-detail">
                  <span className="block-section-identity-label">College</span>
                  <span className="block-section-identity-value">{colleges.find((record) => record.id === collegeId(item))?.name || collegeId(item) || "Unknown"}</span>
                </div>
                <div className="block-section-identity-detail">
                  <span className="block-section-identity-label">Program &amp; Track</span>
                  <span className="block-section-identity-value">{item.programCode + (item.major ? " · " + item.major : "")}</span>
                </div>
                <div className="block-section-identity-detail">
                  <span className="block-section-identity-label">Year Level</span>
                  <span className="block-section-identity-value">{"Year " + year(item.yearLevel)}</span>
                </div>
              </div> },
              { key: "termId", label: "Academic Term", render: termLabel },
              { key: "curriculum", label: "Curriculum", render: (item) => {
                const curriculum = curriculumOf(item);
                return curriculum ? curriculumLabel(curriculum) : "Not assigned";
              } },
              { key: "capacity", label: "Capacity Summary", render: (item) => <dl className="block-section-capacity">
                <div className="block-section-capacity-item"><dt>Capacity</dt><dd>{item.capacity}</dd></div>
                <div className="block-section-capacity-item"><dt>Original proposed</dt><dd>{countStatus(item.id, "PROPOSED")}</dd></div>
                <div className="block-section-capacity-item"><dt>Original confirmed</dt><dd>{countStatus(item.id, "CONFIRMED")}</dd></div>
                {admissionsProjectBlock(item) ? <>
                  <div className="block-section-capacity-item"><dt>Admissions demo</dt><dd>{capacityText(reservedAdmissions(item))}</dd></div>
                  <div className="block-section-capacity-item"><dt>Total occupied</dt><dd>{capacityText(count(item.id))}</dd></div>
                </> : null}
                <div className="block-section-capacity-item"><dt>Available</dt><dd>{capacityText(availablePlaces(item))}</dd></div>
              </dl> },
              { key: "occupancy", label: "Capacity Status", render: (item) => <StatusBadge
                value={occupancyStatus(item) === "FULL" ? "FULL"
                  : occupancyStatus(item) === "NEAR_FULL" ? "NEAR_CAPACITY"
                    : occupancyStatus(item) === "UNKNOWN" ? "UNKNOWN" : "OPEN"}
                label={occupancyStatus(item) === "FULL" ? "Full"
                  : occupancyStatus(item) === "NEAR_FULL" ? "Near Capacity"
                    : occupancyStatus(item) === "UNKNOWN" ? pendingCapacityLabel : "Available"} /> },
              { key: "status", label: "Section Status", render: (item) => <StatusBadge value={item.status} label={item.status === "DRAFT" ? "Draft" : item.status === "PUBLISHED" ? "Published" : item.status} /> },
              { key: "actions", label: "Actions", render: (item) => <TableActions>
                <TableActionButton tone="view" onClick={() => showSection(item)}>Details</TableActionButton>
                <TableActionButton tone="edit" disabled={isSyntheticDemo || protectedRecord(item)} onClick={() => openSection(item)}>Edit</TableActionButton>
                <TableActionButton tone="review" disabled={isSyntheticDemo ||
                  (!admissionsProjectBlock(item) && (confirmedRecord(item) || item.status === "ARCHIVED"))}
                  onClick={() => showSection(item, "roster")}>Roster</TableActionButton>
                <TableActionButton tone="review" disabled={isSyntheticDemo ||
                  (!admissionsProjectBlock(item) && (confirmedRecord(item) ||
                    item.status === "ARCHIVED" || countStatus(item.id, "PROPOSED") === 0))}
                  onClick={() => {
                    if (admissionsProjectBlock(item)) {
                      showSection(item, "roster");
                    } else {
                      setSectionId(item.id);
                      openTransfer("");
                    }
                  }}>Transfer</TableActionButton>
                <TableActionButton tone="schedule" onClick={() => openSchedule(item)}>Schedule</TableActionButton>
              </TableActions> },
            ]} />
          </div>
        </> : <>

          <div className="section-header block-heading">
            <div><h2>Class Schedule Planning</h2><p>Assign professors, rooms and multiple weekly meetings for each subject class.</p></div>
            <div className="action-row">
              <Button variant="secondary" disabled={!chosen} onClick={() => showSection(chosen, "timetable")}>View Timetable</Button>
              <Button disabled={isSyntheticDemo || !chosen || protectedRecord(chosen) || !chosenClasses.length} onClick={() => editMeeting()}>Add Meeting</Button>
            </div>
          </div>
          <div className="block-schedule-select">
            <FilterControl label="Block Section" value={chosen?.id || ""} onChange={setScheduleId}
              options={options(filtered, (item) => item.id, (item) => item.code + " · " + termLabel(item))} />
            {chosen && <div className="block-selected-description">
              <strong>{chosen.code}</strong>
              <span>{chosen.programCode + (chosen.major ? " · " + chosen.major : "")} · Year {year(chosen.yearLevel)} · {termLabel(chosen)}</span>
              <StatusBadge value={chosen.status} label={chosen.status === "PUBLISHED" ? "Published" : chosen.status === "DRAFT" ? "Draft" : chosen.status} />
            </div>}
          </div>
          {chosen ? <>
            <div className="stats-grid block-stats">
              <Metric label="Subject Classes" value={chosenClasses.length} />
              <Metric label="Weekly Meetings" value={chosenMeetings.length} />
              <Metric label="Subjects Scheduled" value={new Set(chosenMeetings.map((item) => classes.find((entry) => entry.id === item.subjectClassId)?.subjectCode)).size} />
              <Metric label="Plan Status" value={chosen.status === "PUBLISHED" ? "Published" : confirmedRecord(chosen) ? "Protected" : chosen.status === "DRAFT" ? "Draft" : chosen.status} />
            </div>
            <h3 className="block-title">Subject Classes</h3>
            <DataTable rowKey="id" rows={chosenClasses} emptyMessage="No subject classes are assigned to this block." columns={[
              { key: "subjectCode", label: "Subject", render: (item) => displaySubjectCode(item.subjectCode) + " · " + (subjects.find((entry) => entry.code === item.subjectCode)?.name || "Subject") },
              { key: "professorId", label: "Professor", render: (item) => nameOf(professors.find((entry) => entry.id === item.professorId)) },
              { key: "meetingCount", label: "Weekly Meetings", render: (item) => chosenMeetings.filter((entry) => entry.subjectClassId === item.id).length },
              { key: "actions", label: "Actions", render: (item) => <TableActions><TableActionButton tone="schedule" disabled={isSyntheticDemo || protectedRecord(chosen)} onClick={() => editMeeting(null, item)}>Add Meeting</TableActionButton></TableActions> },
            ]} />
            <h3 className="block-title">Weekly Meeting Plan</h3>
            <DataTable rowKey="id" rows={chosenMeetings} emptyMessage="No meeting times have been planned." columns={[
              { key: "subject", label: "Subject", render: (item) => <MeetingSubject item={item} classes={classes} subjects={subjects} /> },
              { key: "day", label: "Day", render: (item) => DAY_NAMES[item.day] || item.day },
              { key: "start", label: "Start", render: (item) => timeLabel(item.start) },
              { key: "end", label: "End", render: (item) => timeLabel(item.end) },
              { key: "roomId", label: "Room", render: (item) => rooms.find((entry) => entry.id === item.roomId)?.name || "Unassigned" },
              { key: "professor", label: "Professor", render: (item) => nameOf(professors.find((entry) => entry.id === classes.find((cls) => cls.id === item.subjectClassId)?.professorId)) },
              { key: "record", label: "Record", render: (item) => <StatusBadge value={meetingStatus(item)} label={meetingStatus(item) === "PUBLISHED" ? "Published" : "Proposed"} /> },
              { key: "actions", label: "Actions", render: (item) => <TableActions>
                <TableActionButton tone="view" onClick={() => { setMeetingId(item.id); setDialog("meeting-details"); }}>View</TableActionButton>
                <TableActionButton tone="edit" disabled={isSyntheticDemo || protectedRecord(chosen)} onClick={() => editMeeting(item)}>Edit</TableActionButton>
                <TableActionButton tone="danger" disabled={isSyntheticDemo || protectedRecord(chosen)} onClick={() => { setMeetingId(item.id); setDialog("remove"); }}>Delete</TableActionButton>
              </TableActions> },
            ]} />
            <div className="block-footer"><p>Finalized class schedules remain planning records. Official student enrollment requires Registrar confirmation.</p>
              <Button variant="secondary" disabled={isSyntheticDemo || protectedRecord(chosen) || !chosenMeetings.length} onClick={() => showSection(chosen, "finalize")}>Finalize Block Schedule</Button></div>
          </> : <div className="block-empty">Select a block section to begin schedule planning.</div>}
        </>}
      </InternalTabs>

      <Modal open={dialog === "section-form"} title={sectionId ? "Edit Block Section" : "Create Block Section"} className="academic-setup-wide-modal" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" form="block-section-form">Save Block</Button></>}>
        <form id="block-section-form" className="form-grid" onSubmit={submitSection}>
          <Field label="Academic Term"><SelectField required disabled={Boolean(sectionId)} value={sectionForm.termId} placeholder="Select term"
            choices={options(terms, (item) => item.id, (item) => item.label || item.id)}
            onChange={(value) => setSectionForm((current) => ({ ...current, termId: value,
              letter: nextLetter(current.programCode, current.major, current.yearLevel, value) }))} /></Field>
          <Field label="College"><SelectField required disabled={Boolean(sectionId)} value={sectionForm.collegeId} placeholder="Select college"
            choices={options(colleges, (item) => item.id, (item) => item.name || item.id)}
            onChange={(value) => setSectionForm((current) => {
              const firstProgram = programs.find((item) => item.departmentId === value || item.collegeId === value);
              const code = firstProgram?.code || "";
              const initialCurriculum = curricula.find((item) => (item.program || item.programCode) === code && !item.major && item.status === "Active");
              return { ...current, collegeId: value, programCode: code, major: "",
                curriculumId: initialCurriculum?.id || "",
                letter: nextLetter(code, "", current.yearLevel, current.termId) };
            })} /></Field>
          <Field label="Program"><SelectField required disabled={Boolean(sectionId)} value={sectionForm.programCode} placeholder="Select program"
            choices={options(programs.filter((item) => !sectionForm.collegeId || item.departmentId === sectionForm.collegeId || item.collegeId === sectionForm.collegeId),
              (item) => item.code, (item) => item.code + " · " + item.name)}
            onChange={(value) => setSectionForm((current) => {
              const active = curricula.find((item) => (item.program || item.programCode) === value && !item.major && item.status === "Active");
              return { ...current, programCode: value, major: "", curriculumId: active?.id || "",
                letter: nextLetter(value, "", current.yearLevel, current.termId) };
            })} /></Field>
          {formCurricula.some((item) => item.major) && <Field label="Major or Track"><SelectField required value={sectionForm.major} disabled={Boolean(sectionId)} placeholder="Select major"
            choices={options([...new Set(formCurricula.map((item) => item.major || ""))].filter(Boolean), String, String)}
            onChange={(value) => setSectionForm((current) => {
              const active = formCurricula.find((item) => item.major === value && item.status === "Active");
              return { ...current, major: value, curriculumId: active?.id || "",
                letter: nextLetter(current.programCode, value, current.yearLevel, current.termId) };
            })} /></Field>}
          <Field label="Active Curriculum Version"><SelectField required disabled={Boolean(sectionId)} value={sectionForm.curriculumId} placeholder="Select active curriculum"
            choices={options(availableCurricula, (item) => item.id, curriculumLabel)}
            onChange={(value) => setSectionForm((current) => ({ ...current, curriculumId: value }))} /></Field>
          <Field label="Year Level"><SelectField disabled={Boolean(sectionId)} value={String(sectionForm.yearLevel)}
            choices={options(YEARS, String, (item) => "Year " + item)}
            onChange={(value) => setSectionForm((current) => ({ ...current, yearLevel: Number(value),
              letter: nextLetter(current.programCode, current.major, Number(value), current.termId) }))} /></Field>
          <Field label="Student Capacity"><input type="number" min="1" max="500" required value={sectionForm.capacity}
            onChange={(event) => setSectionForm((current) => ({ ...current, capacity: event.target.value }))} /></Field>
          <Field label="Section Letter"><SelectField required disabled={Boolean(sectionId)} value={sectionForm.letter} placeholder="Choose letter"
            choices={options([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"], String, String)}
            onChange={(value) => setSectionForm((current) => ({ ...current, letter: value }))} /></Field>
          <Field label="Generated Block Code"><input readOnly value={section?.code || generatedCode} aria-describedby="block-code-help" /></Field>
          <p id="block-code-help" className="academic-helper block-form-note">Codes follow PROGRAM-YEARLETTER. Section letters must be unique for their track, year and term.</p>
          <div className="block-curriculum-preview block-form-note">
            <h3>Subjects in the selected curriculum</h3>
            <p className="academic-helper">{sectionForm.curriculumId ? "Subjects for the selected year and semester" : "Select an active curriculum to preview its subjects."}</p>
            <ul>
              {rows(formCurriculum?.assignments).filter((item) => year(item.yearLevel) === year(sectionForm.yearLevel)
                && item.semester === terms.find((entry) => entry.id === sectionForm.termId)?.semester)
                .map((item) => <li key={item.subjectCode}>{displaySubjectCode(item.subjectCode)} · {subjects.find((entry) => entry.code === item.subjectCode)?.name || "Subject"}</li>)}
            </ul>
          </div>
          {formError && <p className="block-error" role="alert">{formError}</p>}
        </form>
      </Modal>

      <Modal open={dialog === "details" && Boolean(section)} title={section ? "Block Details · " + section.code : "Block Details"}
        className="academic-setup-wide-modal" onClose={close} footer={<Button variant="ghost" onClick={close}>Close</Button>}>
        {section && <>
          <Details items={[
            ["College", colleges.find((item) => item.id === collegeId(section))?.name || collegeId(section) || "Unknown"],
            ["Program", section.programCode + (section.major ? " · " + section.major : "")],
            ["Academic Term", termLabel(section)],
            ["Year Level", "Year " + year(section.yearLevel)],
            ["Curriculum", curriculumOf(section) ? curriculumLabel(curriculumOf(section)) : "Not assigned"],
            ["Status", section.status],
            ["Capacity", section.capacity],
            ["Original Proposed Assignments", countStatus(section.id, "PROPOSED")],
            ["Original Confirmed Assignments", countStatus(section.id, "CONFIRMED")],
            ...(admissionsProjectBlock(section) ? [
              ["Admissions Demo Reservations", capacityText(reservedAdmissions(section))],
              ["Total Occupied", capacityText(count(section.id))],
            ] : []),
            ["Available Places", capacityText(availablePlaces(section))],
          ]} />
          <h3 className="block-title">Curriculum Subjects</h3>
          <DataTable rowKey="subjectCode" rows={curriculumSubjects(section)} emptyMessage="No subject allocations match the current curriculum and term."
            columns={[
              { key: "subjectCode", label: "Subject Code", render: (item) => displaySubjectCode(item.subjectCode) },
              { key: "subjectName", label: "Subject Name", render: (item) => subjects.find((row) => row.code === item.subjectCode)?.name || "Subject" },
              { key: "units", label: "Units", render: (item) => subjects.find((row) => row.code === item.subjectCode)?.units ?? "Not specified" },
            ]} />
          <h3 className="block-title">Original Project Roster ({roster.length})</h3>
          <DataTable rowKey="id" rows={roster} emptyMessage="No original project assignments are recorded."
            columns={[
              { key: "studentNumber", label: "Student Number", render: (item) => studentOf(item)?.studentNumber },
              { key: "fullName", label: "Student", render: (item) => nameOf(studentOf(item)) },
              { key: "sex", label: "Sex", render: (item) => studentOf(item)?.sex || "Not available" },
              { key: "classification", label: "Classification", render: (item) => studentOf(item)?.classification || "Not evaluated" },
              { key: "progression", label: "Progression", render: (item) => studentOf(item)?.progressionStatus || studentOf(item)?.progression || "Refer to Academic Review" },
              { key: "status", label: "Assignment", render: (item) => <StatusBadge value={item.status} label={item.status || "Proposed"} /> },
            ]} />
          {admissionsVisible ? <section aria-label="Admissions demonstration roster" style={{ marginTop: 24 }}>
            <h3 className="block-title">Admissions Demonstration Roster ({Array.isArray(admissionsCapacityStudents)
              ? admissionsDetailRoster.length : capacityText(null)})</h3>
            <p className="academic-demo-note">These real Admissions student identities have separate project demonstration placements.
              Confirmation here is demonstration only and does not mean official university enrollment.</p>
            <DataTable rowKey="id" rows={admissionsDetailRoster}
              emptyMessage={Array.isArray(admissionsCapacityStudents)
                ? "No Admissions demonstration placements are recorded in this block."
                : admissionsCapacityError || "Checking authorized Admissions demonstration placements..."}
              columns={[
                { key: "studentNumber", label: "University ID" },
                { key: "name", label: "Admissions Student" },
                { key: "type", label: "Student Type" },
                { key: "assignedStatus", label: "Demonstration Status", render: (person) =>
                  <StatusBadge value={person.assignedStatus || "UNKNOWN"}
                    label={person.assignedStatus || "Unknown"} /> },
              ]} />
          </section> : null}
          <div className="action-row block-dialog-actions">
            <Button variant="secondary" disabled={isSyntheticDemo ||
              (!admissionsProjectBlock(section) && (confirmedRecord(section) || section.status === "ARCHIVED"))}
              onClick={() => showSection(section, "roster")}>Manage Roster</Button>
            <Button variant="secondary" onClick={() => openSchedule(section)}>Open Class Schedule</Button>
          </div>
        </>}
      </Modal>

      <Modal open={dialog === "roster" && Boolean(section)} title={section ? "Block Student Roster · " + section.code : "Block Student Roster"}
        className="academic-setup-wide-modal" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Close</Button><Button disabled={isSyntheticDemo || !studentIds.length ||
          availablePlaces(section) === null || confirmedRecord(section) || section?.status === "ARCHIVED"}
          onClick={() => result(assignBlockStudents({ sectionId, studentIds }), "Proposed assignments saved.")}>Assign Selected ({studentIds.length})</Button>
          {admissionsVisible ? <Button disabled={!admissionsCanAssign || admissionsLoading ||
              admissionsLoadedBlockId !== sectionId || Boolean(admissionsError)}
            onClick={() => openAdmissionsEditor("ASSIGN")}>Assign Admissions Student</Button> : null}</>}>
        {section && <>
          <p className="academic-demo-note">
            Available places: {capacityText(availablePlaces(section))}.
            {admissionsVisible
              ? ` Combined occupancy includes ${blockCounts.get(section.id)?.occupied || 0} original project roster assignments and ${capacityText(reservedAdmissions(section))} Admissions demonstration reservations.`
              : " Only proposed assignments are edited here."}
            {" "}Official enrollment and Registrar confirmation remain unchanged.
          </p>
          {isLive && !isSyntheticDemo ? <section aria-label="Verified institutional Admissions students" style={{ marginTop: 20, marginBottom: 20 }}>
            <h3 className="block-title">Verified Admissions Students ({verifiedAdmissions.length})</h3>
            <p className="academic-demo-note">Real Admissions students are listed separately from demonstration reservations. Transferees who have not undergone year level and curriculum evaluation remain visible but cannot be assigned yet.</p>
            <Button variant="secondary" disabled={verifiedAdmissionsLoading} onClick={refreshVerifiedAdmissions}>
              {verifiedAdmissionsLoading ? "Loading..." : "Refresh Verified Admissions"}
            </Button>
            {verifiedAdmissionsError ? <p role="alert" className="block-error">{verifiedAdmissionsError}</p> : null}
            <DataTable rowKey="id"
              rows={verifiedAdmissions.filter((person) => person.programCode === section.programCode)}
              emptyMessage="No verified real Admissions students match this block program."
              columns={[
                { key: "studentNumber", label: "Student Number" },
                { key: "fullName", label: "Admitted Student" },
                { key: "studentType", label: "Type" },
                { key: "yearLevelNumber", label: "Evaluated Year", render: (person) => person.yearLevelNumber ? "Year " + person.yearLevelNumber : "Pending evaluation" },
                { key: "curriculumCode", label: "Curriculum", render: (person) => person.curriculumCode || "Pending evaluation" },
                { key: "studentStatus", label: "Admission" },
              ]} />
            <label className="field">Propose eligible institutional student
              <select value={verifiedSelectedId} onChange={(event) => setVerifiedSelectedId(event.target.value)}>
                <option value="">Select evaluated Admissions student</option>
                {verifiedAdmissions.filter((person) => person.programCode === section.programCode &&
                  person.yearLevelNumber === year(section.yearLevel) &&
                  person.curriculumCode === section.curriculumId &&
                  person.accountStatus === "Active" &&
                  (person.studentType !== "TRANSFEREE" || person.classification) &&
                  !section.syntheticSourceKey && !curricula.find((item) => item.id === section.curriculumId)?.isProjectOnly)
                  .map((person) => <option key={person.id} value={person.id}>{person.fullName} · {person.studentNumber}</option>)}
              </select>
            </label>
            <Button disabled={!verifiedSelectedId || verifiedPlacementBusy || confirmedRecord(section) || section?.status === "ARCHIVED"}
              onClick={placeVerifiedAdmission}>{verifiedPlacementBusy ? "Saving..." : "Propose Institutional Placement"}</Button>
            <p className="academic-demo-note">Only real blocks with an official active curriculum are accepted by the protected database function. This never confirms Registrar enrollment.</p>
          </section> : null}
          <h3 className="block-title">Existing Project Roster ({roster.length})</h3>
          <DataTable rowKey="id" rows={roster} emptyMessage="No original project assignments in this block."
            columns={[
              { key: "number", label: "Student Number", render: (item) => studentOf(item)?.studentNumber },
              { key: "student", label: "Student", render: (item) => nameOf(studentOf(item)) },
              { key: "sex", label: "Sex", render: (item) => studentOf(item)?.sex || "Not available" },
              { key: "classification", label: "Classification", render: (item) => studentOf(item)?.classification || "Unknown" },
              { key: "actions", label: "Actions", render: (item) => <TableActions><TableActionButton tone="edit" disabled={item.status === "CONFIRMED" || confirmedRecord(section)} onClick={() => openTransfer(item.studentId)}>Transfer</TableActionButton></TableActions> },
            ]} />
          {admissionsVisible ? <section aria-label="Admissions demonstration roster" style={{ marginTop: 24 }}>
            <h3 className="block-title">Admissions demonstration roster ({admissionsRoster.length})</h3>
            <p className="academic-demo-note">
              This is a separately labeled project demonstration assignment for real Admissions
              student identities. It does not create an official enrollment, change Admissions
              decisions, or generate an official Certificate of Registration. Existing fictional
              project students remain in the roster above.
            </p>
            <div className="action-row" style={{ marginBlock: 12 }}>
              <Button variant="secondary" disabled={admissionsLoading}
                onClick={() => loadAdmissionsRoster(section)}>
                {admissionsLoading ? "Loading Admissions students..." : "Refresh Admissions Roster"}
              </Button>
            </div>
            {admissionsError ? <p className="block-error" role="alert">{admissionsError}</p> : null}
            <DataTable rowKey="id" rows={admissionsRoster}
              emptyMessage={admissionsLoading
                ? "Loading authorized Admissions roster..."
                : "No Admissions demonstration assignments are recorded for this block."}
              columns={[
                { key: "studentNumber", label: "University ID" },
                { key: "name", label: "Admissions Student" },
                { key: "type", label: "Student Type" },
                { key: "assignment", label: "Placement", render: (person) =>
                  <StatusBadge value={person.assignedStatus || "PROPOSED"}
                    label={`${person.assignedStatus || "PROPOSED"} · Demonstration only`} /> },
                { key: "actions", label: "Actions", render: (person) =>
                  <TableActions><TableActionButton tone="edit"
                    disabled={!isAdmissionsPhase8Transferable(person) ||
                      !admissionsCandidates.some((candidate) => candidate.id === person.id) ||
                      !admissionsDestinationBlocks.length}
                    onClick={() => openAdmissionsEditor("TRANSFER", person.id)}>
                    Transfer Admissions Student
                  </TableActionButton></TableActions> },
              ]} />
          </section> : null}
          <div className="block-student-heading">
            <h3>Eligible Student Selection ({allowed.length})</h3>
            <div className="action-row">
              <Button variant="secondary" disabled={!studentIds.length} onClick={() => setStudentIds([])}>Deselect All</Button>
              <Button variant="secondary" disabled={isSyntheticDemo || !allowed.length ||
                availablePlaces(section) === null || availablePlaces(section) === 0 ||
                confirmedRecord(section) || section?.status === "ARCHIVED"}
                onClick={() => setStudentIds(allowed.filter((item) => (nameOf(item) + " " + item.studentNumber).toLowerCase().includes(rosterSearch.toLowerCase()))
                  .slice(0, availablePlaces(section) ?? 0).map((item) => item.id))}>Select Available</Button>
            </div>
          </div>
          <SearchControl value={rosterSearch} onChange={setRosterSearch} label="Search students for block assignment" placeholder="Search student name or number" />
          <div className="block-student-list">
            {candidates.length ? candidates.filter((item) =>
              (nameOf(item) + " " + item.studentNumber).toLowerCase().includes(rosterSearch.toLowerCase())).map((item) => {
              const eligible = allowed.some((entry) => entry.id === item.id);
              return <label className="block-student-choice" key={item.id}>
                <input type="checkbox" disabled={isSyntheticDemo || !eligible || confirmedRecord(section) || section?.status === "ARCHIVED"} checked={studentIds.includes(item.id)}
                  onChange={(event) => setStudentIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
                <span><strong>{nameOf(item)}</strong><small>{item.studentNumber} · {item.classification || "Unclassified"}
                  {" · " + (item.progression || "Progression pending")}
                  {eligible ? "" : " · " + (item.eligibilityReason || (item.status !== "ACTIVE" ? "Inactive student record" : "Review curriculum eligibility"))}</small></span>
              </label>;
            }) : <p className="block-empty">No matching students are currently available for this block.</p>}
          </div>
          {formError && <p className="block-error" role="alert">{formError}</p>}
        </>}
      </Modal>

      <Modal open={dialog === "admissions-editor" && admissionsVisible}
        title={admissionsMode === "TRANSFER" ? "Transfer Admissions Student" : "Assign Admissions Student"}
        className="academic-setup-wide-modal"
        onClose={() => { setDialog("roster"); setFormError(""); }}
        footer={<>
          <Button variant="ghost" onClick={() => { setDialog("roster"); setFormError(""); }}>Back to Roster</Button>
          <Button type="submit" form="admissions-project-assignment-form"
            disabled={admissionsSaving || !admissionsStudentId || !admissionsReason.trim() ||
              (admissionsMode === "TRANSFER" && !admissionsDestinationId)}>
            {admissionsSaving ? "Saving..." : admissionsMode === "TRANSFER"
              ? "Transfer Admissions Student" : "Save Demonstration Assignment"}
          </Button>
        </>}>
        {admissionsVisible ? <form id="admissions-project-assignment-form"
          className="form-grid" onSubmit={submitAdmissionsAssignment}>
          <div className="notice">
            Project demonstration only. Your choice links the real Admissions identity to
            fictional P8F26 demonstration block resources, without official registration
            or changes to the original fictional student roster.
          </div>
          {admissionsMode === "ASSIGN" ? (
            <>
              <Field label="Find Admissions student by name or university ID">
                <input type="search" value={rosterSearch}
                  onChange={(event) => setRosterSearch(event.target.value)}
                  placeholder="Search Admissions students" />
              </Field>
              <Field label="Eligible Admissions student">
                <SelectField required value={admissionsStudentId} onChange={setAdmissionsStudentId}
                  placeholder="Choose verified Admissions student"
                  choices={options(admissionsAvailable.filter((person) =>
                    (person.name + " " + person.studentNumber).toLowerCase().includes(rosterSearch.toLowerCase())),
                  (person) => person.id, (person) =>
                    `${person.studentNumber} · ${person.name} · ${person.type || "Admissions"}`)} />
              </Field>
              {alreadyAssignedAdmissions.map((person) => <p className="academic-demo-note"
                key={person.id} role="status">
                {person.studentNumber} · {person.name} is already assigned to
                {" "}{person.assignedBlockCode || "a demonstration block"}
                {" "}({person.assignedStatus || "PROPOSED"}).
                {person.assignedBlockId === section?.id
                  ? " View the Admissions demonstration roster instead of assigning again."
                  : " A transfer requires the existing block's authorized transfer action."}
              </p>)}
            </>
          ) : (
            <Details items={[
              ["Student", selectedAdmissionsStudent?.name || "Not available"],
              ["University ID", selectedAdmissionsStudent?.studentNumber || "Not available"],
              ["Current Project Block", section?.code],
            ]} />
          )}
          <Details items={[
            ["Program", section?.programCode],
            ["Recorded Year Level", section?.yearLevel],
            ["Current Project Term", termLabel(section)],
          ]} />
          {selectedAdmissionsStudent?.needsGwaVerification ? <p className="notice warning">
            Academic GWA verification is pending for this student. The protected
            assignment action will decide whether the student can be placed.
          </p> : null}
          {admissionsMode === "TRANSFER" ? (
            <Field label="Destination Project Block">
              <SelectField required value={admissionsDestinationId}
                placeholder="Select matching P8F26 demonstration block"
                onChange={setAdmissionsDestinationId}
                choices={options(admissionsDestinationBlocks,
                  (item) => item.id, (item) => item.code + " · " + termLabel(item))} />
            </Field>
          ) : (
            <Details items={[["Destination Project Block", section?.code]]} />
          )}
          <Field label={admissionsMode === "TRANSFER"
            ? "Reason for project demonstration transfer"
            : "Reason for project demonstration assignment"}>
            <textarea required maxLength={1000} value={admissionsReason}
              onChange={(event) => setAdmissionsReason(event.target.value)}
              placeholder="Record the Coordinator's academic or demonstration placement rationale" />
          </Field>
          {formError ? <p className="block-error" role="alert">{formError}</p> : null}
        </form> : null}
      </Modal>

      <Modal open={dialog === "transfer" && Boolean(section)} title="Transfer Proposed Student" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button disabled={isSyntheticDemo || confirmedRecord(section) || section?.status === "ARCHIVED"} type="submit" form="block-transfer-form">Transfer</Button></>}>
        <form id="block-transfer-form" className="form-grid" onSubmit={(event) => {
          event.preventDefault();
          result(transferBlockStudent({ studentId: transferId, fromSectionId: sectionId, toSectionId: destinationId, reason: transferReason }), "Proposed transfer saved.");
        }}>
          <Field label="Student"><SelectField required placeholder="Select student" value={transferId} onChange={setTransferId}
            choices={options(roster, (item) => item.studentId, (item) => nameOf(studentOf(item)) + " · " + studentOf(item)?.studentNumber)} /></Field>
          <Field label="Destination Block"><SelectField required placeholder="Select destination" value={destinationId} onChange={setDestinationId}
            choices={options(destinations, (item) => item.id, (item) => item.code + " · " + (Number(item.capacity) - count(item.id)) + " spaces")} /></Field>
          {isLive && <Field label="Transfer Reason"><textarea required value={transferReason} onChange={(event) => setTransferReason(event.target.value)} placeholder="Enter the academic or scheduling reason" /></Field>}
          <p className="academic-helper block-form-note">Available destinations share the same program, track, year and academic term, with space for the student.</p>
          {formError && <p className="block-error" role="alert">{formError}</p>}
        </form>
      </Modal>

      <Modal open={dialog === "meeting-form"} title={meetingId ? "Edit Class Meeting" : "Add Class Meeting"} onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button disabled={isSyntheticDemo || protectedRecord(chosen)} type="submit" form="block-meeting-form">Check Conflicts & Save</Button></>}>
        <form id="block-meeting-form" className="form-grid" onSubmit={saveMeeting}>
          <Field label="Subject Class"><SelectField required value={meetingForm.subjectClassId} onChange={(value) => setMeetingForm((current) => ({ ...current, subjectClassId: value, professorId: classes.find((entry) => entry.id === value)?.professorId || "" }))}
            choices={options(chosenClasses, (item) => item.id, (item) => displaySubjectCode(item.subjectCode) + " · " + (subjects.find((entry) => entry.code === item.subjectCode)?.name || "Subject"))} /></Field>
          <div className="field"><label htmlFor="block-professor-filter">{isLive && !isSyntheticDemo ? "Professor" : "Qualified Professor"}</label>
            <input id="block-professor-filter" type="search" aria-label="Search qualified professors" placeholder="Filter qualified professors"
              value={professorSearch} onChange={(event) => setProfessorSearch(event.target.value)} />
            <SelectField required value={meetingForm.professorId} placeholder="Choose professor" onChange={(value) => setMeetingForm((current) => ({ ...current, professorId: value }))}
              choices={options(qualifiedProfessors, (item) => item.id, (item) => item.name)} />
          </div>
          <Field label="Room"><SelectField required value={meetingForm.roomId} placeholder="Choose room" onChange={(value) => setMeetingForm((current) => ({ ...current, roomId: value }))}
              choices={options(matchingRooms, (item) => item.id, (item) => item.name + " · " +
                (Number(item.capacity) > 0 ? item.capacity + " seats" : "Capacity unverified"))} /></Field>
          <Field label="Day"><SelectField value={meetingForm.day} onChange={(value) => setMeetingForm((current) => ({ ...current, day: value }))}
            choices={options(isLive && !isSyntheticDemo ? DAYS.slice(0, 5) : DAYS, String, (item) => DAY_NAMES[item])} /></Field>
          <Field label="Start"><input type="time" required value={meetingForm.start} onChange={(event) => setMeetingForm((current) => ({ ...current, start: event.target.value }))} /></Field>
          <Field label="End"><input type="time" required value={meetingForm.end} onChange={(event) => setMeetingForm((current) => ({ ...current, end: event.target.value }))} /></Field>
          <p className="academic-helper block-form-note">{isLive && !isSyntheticDemo
            ? "The protected academic database checks block, room and instructor conflicts again when saving."
            : "The demo data provider validates room, instructor and overlapping class meetings when saved."}</p>
          {formError && <p className="block-error" role="alert">{formError}</p>}
        </form>
      </Modal>

      <Modal open={dialog === "meeting-details" && Boolean(meeting)} title="Meeting Details" onClose={close}
        footer={<Button variant="ghost" onClick={close}>Close</Button>}>
        {meeting && <Details items={[
          ["Subject", displaySubjectCode(classes.find((entry) => entry.id === meeting.subjectClassId)?.subjectCode)],
          ["Day", meeting.day],
          ["Time", timeLabel(meeting.start) + " to " + timeLabel(meeting.end)],
          ["Professor", nameOf(professors.find((entry) => entry.id === classes.find((cls) => cls.id === meeting.subjectClassId)?.professorId))],
          ["Room", rooms.find((entry) => entry.id === meeting.roomId)?.name || "Unassigned"],
          ["Record", meetingStatus(meeting) === "PUBLISHED" ? "Published academic schedule" : "Proposed planning record"],
        ]} />}
      </Modal>
      <Modal open={dialog === "remove" && Boolean(meeting)} title="Delete Class Meeting" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="danger" disabled={isSyntheticDemo || protectedRecord(chosen)} onClick={() => result(removeBlockMeeting(meeting.id), "Meeting removed.")}>Delete Meeting</Button></>}>
        <p>Delete this proposed {meeting?.day} meeting from {timeLabel(meeting?.start)} to {timeLabel(meeting?.end)}?</p>
        {formError && <p className="block-error" role="alert">{formError}</p>}
      </Modal>
      <Modal open={dialog === "finalize" && Boolean(section)} title="Finalize Block Schedule" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button disabled={isSyntheticDemo || protectedRecord(section)} onClick={() => result(finalizeBlockSchedule(section.id), "Block schedule finalized.")}>Finalize Schedule</Button></>}>
        <p>Finalize the proposed class schedule for <strong>{section?.code}</strong>? Conflict checks run before publishing. Registrar confirmed records remain protected.</p>
        {formError && <p className="block-error" role="alert">{formError}</p>}
      </Modal>
      <Modal open={dialog === "reset"} title="Reset Block Planning Demo Data" onClose={close}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="danger"
          onClick={async () => {
            if (await result(resetBlockDemoData(), "Demo planning restored.")) {
              setScheduleId(""); setSectionId(""); setStudentIds([]); setMeetingId("");
            }
          }}>Reset Demo Planning</Button></>}>
        <p>Restore the original sample block sections, student proposals, subject classes and meeting plans? Current edits to this local demo planning data will be replaced. Official Registrar enrollment and other demo records are unaffected.</p>
        {formError && <p className="block-error" role="alert">{formError}</p>}
      </Modal>
      <Modal open={dialog === "timetable" && Boolean(section)} title={section ? "Weekly Timetable · " + section.code : "Weekly Timetable"}
        className="academic-setup-wide-modal" onClose={close} footer={<Button variant="ghost" onClick={close}>Close</Button>}>
        {section && <DataTable rowKey="id"
          rows={meetings.filter((item) => classes.some((entry) => entry.id === item.subjectClassId && entry.sectionId === section.id))
            .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || String(a.start).localeCompare(String(b.start)))}
          emptyMessage="No weekly meetings have been planned for this block."
          columns={[
            { key: "day", label: "Day" },
            { key: "time", label: "Time", render: (item) => timeLabel(item.start) + " to " + timeLabel(item.end) },
            { key: "subject", label: "Subject", render: (item) => <MeetingSubject item={item} classes={classes} subjects={subjects} /> },
            { key: "room", label: "Room", render: (item) => rooms.find((entry) => entry.id === item.roomId)?.name || "Unassigned" },
            { key: "professor", label: "Professor", render: (item) => nameOf(professors.find((entry) => entry.id === classes.find((cls) => cls.id === item.subjectClassId)?.professorId)) },
          ]} />}
      </Modal>
    </div>
  );
}
