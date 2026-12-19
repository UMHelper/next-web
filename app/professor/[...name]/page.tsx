import React, { Suspense } from 'react';

import { AssistantHeaderAsk } from '@/components/assistant/assistant-header-ask';
import { CourseGridSkeleton } from '@/components/loading-skeletons';
import { Masonry } from '@/components/masonry';
import { ProfCourseCard } from '@/components/prof-card';
import { createAdConfig } from '@/lib/ads/ad-config-server';
import { withAdSlots } from '@/lib/ads/ad-slots';
import { fetchCourseListByProf } from '@/lib/database/get-course-info';
import { buildProfessorMetadata } from '@/lib/seo';

export const revalidate = 3600;

type ProfessorPageProps = {
    params: Promise<{ name: string[] }>;
};

export async function generateMetadata({ params }: ProfessorPageProps) {
    const { name } = await params
    const prof_name = name.join("/").replaceAll("%20", " ").replaceAll('%24', '/').toUpperCase()
    return buildProfessorMetadata(prof_name)
}

async function ProfessorCourses({ name }: { name: string }) {
    const { data, error }: { data: any, error: any } = await fetchCourseListByProf({ name })
    if (error) {
        // TODO: add error page
        return <div>error</div>
    }

    const ads = createAdConfig()

    return (
        <div className='max-w-screen-xl mx-auto p-4'>
            <Masonry col={3} className="">
                {withAdSlots(data, {
                    getKey: (course: any, index: number) => String(course.course_id ?? index),
                    renderItem: (course: any, index: number) => (
                        <ProfCourseCard
                            key={index}
                            data={course}
                            code={course.course_id}
                            listName="professor_courses"
                            position={index}
                        />
                    ),
                    ads,
                })}
            </Masonry>
        </div>
    )
}

const ProfessorPage = async ({ params }: ProfessorPageProps) => {
    const { name } = await params
    const prof_name = name.join("/").replaceAll("%20", " ").replaceAll('%24', '/').toUpperCase()

    return (
        <>
            <div className='bg-gradient-to-r from-brand-from to-brand-to text-white p-3'>
                <div className='max-w-screen-xl mx-auto flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between'>
                    <div className='break-words text-3xl font-semibold'>
                        {prof_name.toUpperCase().replaceAll("%20", " ").replaceAll('%24', '/')}
                    </div>
                    <AssistantHeaderAsk />
                </div>
            </div>
            <Suspense fallback={<CourseGridSkeleton count={6} />}>
                <ProfessorCourses name={prof_name} />
            </Suspense>
        </>
    )
}

export default ProfessorPage
