type Member = {
  name: string
  role: string
  status: string
}

type Env = {
  DB: {
    prepare: (query: string) => {
      bind: (...values: string[]) => {
        first: () => Promise<Member | null>
      }
    }
  }
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const email = context.request.headers.get('Cf-Access-Authenticated-User-Email')
  if (!email) {
    return Response.json(null, { status: 403 })
  }

  const member = await context.env.DB.prepare(
    'SELECT name, role, status FROM members WHERE email = ?',
  )
    .bind(email)
    .first()

  if (!member) {
    return Response.json(null, { status: 403 })
  }

  return Response.json({
    email,
    name: member.name,
    role: member.role,
    status: member.status,
  })
}
