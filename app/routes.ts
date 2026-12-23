import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
    index("routes/landing.tsx"),
    route('loginregister', 'routes/loginregister.tsx'),
    route('demo', 'routes/demo.tsx'),
    route('explore', 'routes/explore.tsx'),
    route('s/:token', 'routes/shared.tsx'),
    route('resetpassword', 'routes/resetpassword.tsx'),
    route('api/*', 'routes/api.tsx'),
    route('media/:name', 'routes/media.tsx'),
    route('main', 'routes/mainapp.tsx', [
        route('mystack', 'routes/myStack.tsx'),
        route('mystack/:stackid', 'routes/createStack.tsx'),
        route('quiz/:stackid', 'routes/quiz.tsx'),
        route('quiz/results', 'routes/results.tsx'),
        route('stats', 'routes/stats.tsx'),
        route('profile', 'routes/profile.tsx')
    ]),
] satisfies RouteConfig;
