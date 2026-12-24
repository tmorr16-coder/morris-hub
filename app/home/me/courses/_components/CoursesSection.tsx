"use client";

import { useState } from "react";
import Link from "next/link";
import AddCourseModal from "./AddCourseModal";

interface Course {
  id: string;
  name: string;
  description: string | null;
  instructor: string | null;
  semester: string | null;
  color_tag: string;
}

export default function CoursesSection({ courses: initialCourses }: { courses: Course[] }) {
  const [courses, setCourses] = useState(initialCourses);
  const [showAddModal, setShowAddModal] = useState(false);

  const handleCourseAdded = (newCourse: Course) => {
    setCourses([newCourse, ...courses]);
    setShowAddModal(false);
  };

  return (
    <section className="stack">
      <div className="row-between"><h2 className="sec-title">Your courses</h2>{courses.length > 0 && <button type="button" className="text-btn" onClick={() => setShowAddModal(true)}>Add</button>}</div>
      {courses.length === 0 ? (
        <><p className="muted">Add a course to keep track of assignments and grades.</p><button type="button" className="btn2 btn2--primary" onClick={() => setShowAddModal(true)}>Add a course</button></>
      ) : (
        <div className="plain-card">{courses.map((c) => <Link key={c.id} href={`/home/me/courses/${c.id}`} className="line"><span className="line-main"><b>{c.name}</b>{(c.instructor || c.semester) && <small>{[c.instructor, c.semester].filter(Boolean).join(", ")}</small>}</span></Link>)}</div>
      )}
      {showAddModal && <AddCourseModal onClose={() => setShowAddModal(false)} onCourseAdded={handleCourseAdded} />}
    </section>
  );
}
