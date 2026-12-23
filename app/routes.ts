import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
    index("routes/landing.tsx"),
    route('loginregister', 'routes/loginregister.tsx'),
    route('demo', 'routes/demo.tsx'),
    route('explore', 'routes/explore.tsx'),
    route('s/:token', 'routes/shared.tsx'),
    route('u/:username', 'routes/creator.tsx'),
    route('resetpassword', 'routes/resetpassword.tsx'),
    route('api/*', 'routes/api.tsx'),
    route('media/:name', 'routes/media.tsx'),
    route('main', 'routes/mainapp.tsx', [
        route('mystack', 'routes/myStack.tsx'),
        route('mystack/:stackid', 'routes/createStack.tsx'),
        route('quiz/:stackid', 'routes/quiz.tsx'),
        route('quiz/results', 'routes/results.tsx'),
        route('stats', 'routes/stats.tsx'),
        // Explore again, inside the app's layout, for people who are logged in.
        route('explore', 'routes/explore.tsx', {id: 'app-explore'}),
        route('s/:token', 'routes/shared.tsx', {id: 'app-shared'}),
        route('u/:username', 'routes/creator.tsx', {id: 'app-creator'}),
        route('profile', 'routes/profile.tsx')
    ]),
] satisfies RouteConfig;
