-- Match instructor search across stored double spaces, e.g. "KUOK  WENG MUI".

create or replace function public.search_planner_instructors(
  keyword text,
  faculty text,
  department text,
  page_limit integer,
  page_offset integer
) returns table (
  prof_id text,
  course_count bigint,
  total_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  with matched as (
    select
      p.prof_id,
      count(distinct c."New_code") as course_count
    from public.prof_with_course p
    join public.course_noporf c
      on c."New_code" = public.resolve_course_code(p.course_id)
    where (
      keyword is null
      or btrim(keyword) = ''
      or regexp_replace(p.prof_id, '\s+', ' ', 'g') ilike '%' || regexp_replace(btrim(keyword), '\s+', ' ', 'g') || '%'
    )
      and (
        faculty is null
        or btrim(faculty) = ''
        or btrim(faculty) = 'All'
        or c."Offering_Unit" = btrim(faculty)
      )
      and (
        department is null
        or btrim(department) = ''
        or btrim(department) = 'All'
        or c."Offering_Department" = btrim(department)
      )
    group by p.prof_id
  )
  select
    m.prof_id,
    m.course_count,
    count(*) over() as total_count
  from matched m
  order by m.prof_id
  limit greatest(page_limit, 1)
  offset greatest(page_offset, 0);
$$;

notify pgrst, 'reload schema';
